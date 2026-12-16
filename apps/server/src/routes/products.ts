import { denyTransfer } from './file-policy.js';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { makeModelStl } from '@sv/cad-core';
import {
  QUESTIONS_BY_KEY,
  XP,
  isAnswered,
  nextStage,
  normaliseAnswer,
  stageIndex,
  type AnswerValue,
  type CurrencyCode,
  type StageId,
  type ReviewState,
  type ProductCadModel
} from '@sv/shared';
import { auth } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, notFound, parse, route, uuid } from '../lib/http.js';
import { lockJourneyProject } from '../services/journey-progression.js';
import { modelSourceSchema } from '../services/design-validation.js';
import { insightsFor, rulesFor } from '../services/insights.js';
import { assertMaterial, assertProduct, loadMaterials, loadProduct, loadSuppliers, touchProduct } from '../services/repo.js';
import { canTransition } from '../services/stage-gating.js';
import { notifyStageCompleted, notifyUnblocked } from './collaboration.js';
import type { XpLedger } from '../services/xp.js';
import { recordAnalyticsEvent } from '../services/analytics.js';
import { validateSyncedQuestionValue } from '../services/question-validation.js';
import { productFields, taskFields } from '../lib/record-validation.js';
import { mutate, param } from './util.js';

export const productsRouter = Router();
productsRouter.post('/:id/cad-model', denyTransfer);
productsRouter.get('/:id/cad-model/download', denyTransfer);

async function changeStage(trx: Db, ledger: XpLedger, productId: string, name: string, from: StageId, to: StageId) {
  if (from === to) return;
  // Enforce the journey rules here so the PATCH route and the "apply suggestion"
  // path can never diverge. Backwards moves, retiring and grandfathered stages
  // are allowed; forward moves need a complete checklist.
  const workspaceId = ledger.ctx.workspaceId;
  const current = await loadProduct(trx, workspaceId, productId);
  const materials = new Map((await loadMaterials(trx, workspaceId, current.materials.map((m) => m.materialId))).map((m) => [m.id, m]));
  // Sign-off activities only count once approved, so the gate needs their state.
  const approvalRows = await trx
    .selectFrom('activity_records')
    .select(['activity_key', 'review_state'])
    .where('product_id', '=', productId)
    .execute();
  const approvals = Object.fromEntries(approvalRows.map((r) => [r.activity_key, r.review_state])) as Record<string, ReviewState>;
  const verdict = canTransition(current, to, materials, approvals);
  if (!verdict.allowed) throw conflict(verdict.reason);
  await trx.updateTable('products').set({ stage: to, updated_at: new Date() }).where('id', '=', productId).execute();
  await trx.insertInto('stage_history').values({ product_id: productId, from_stage: from, to_stage: to, user_id: ledger.ctx.userId }).execute();
  if (stageIndex(to) > stageIndex(from) && to !== 'Retired') {
    await ledger.award('stage_advanced', `${productId}:${to}`, XP.stageAdvanced, `${name} moved to ${to}`, productId);
    // One quiet notification, and only to teammates.
    await notifyStageCompleted(trx, {
      workspaceId,
      actorId: ledger.ctx.userId,
      productId,
      productName: name,
      stage: from
    });
  }
}

productsRouter.post(
  '/',
  route(async (req, res) => {
    const body = parse(
      productFields.pick({ name: true, category: true, description: true, imageUrl: true, targetSellingPrice: true }).partial({
        category: true,
        description: true,
        imageUrl: true,
        targetSellingPrice: true
      }),
      req.body
    );
    const result = await mutate(req, async (trx, ledger, ctx) => {
      const row = await trx
        .insertInto('products')
        .values({
          workspace_id: ctx.workspaceId,
          name: body.name,
          category: body.category || 'General',
          description: body.description ?? '',
          image_url: body.imageUrl ?? '',
          target_price: body.targetSellingPrice ?? null,
          stage: 'Idea',
          created_by: ctx.userId,
          updated_at: new Date()
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx.insertInto('stage_history').values({ product_id: row.id, from_stage: null, to_stage: 'Idea', user_id: ctx.userId }).execute();
      await ledger.award('product_created', row.id, XP.productCreated, `Created ${body.name}`, row.id);
      await recordAnalyticsEvent({
        eventType: 'action',
        eventName: 'product.create',
        userId: ctx.userId,
        workspaceId: ctx.workspaceId,
        metadata: { productId: row.id, name: body.name, category: body.category || 'General' }
      }, trx);
      return (await ledger.evaluateProduct(row.id)).product;
    });
    res.status(201).json(result);
  })
);

productsRouter.patch(
  '/:id',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const body = parse(productFields.partial(), req.body);
    const result = await mutate(req, async (trx, ledger, ctx) => {
      if (body.name !== undefined || body.description !== undefined) {
        const alias = await trx.selectFrom('products').select('project_id')
          .where('id', '=', id).where('workspace_id', '=', ctx.workspaceId).executeTakeFirst();
        if (alias?.project_id) {
          await lockJourneyProject(trx, ctx.workspaceId, alias.project_id);
          await trx.updateTable('projects').where('id', '=', alias.project_id).where('workspace_id', '=', ctx.workspaceId)
            .set({ name: body.name, description: body.description, updated_at: new Date() }).execute();
        }
      }
      const current = await trx
        .selectFrom('products')
        .select(['id', 'name', 'stage'])
        .where('id', '=', id)
        .where('workspace_id', '=', ctx.workspaceId)
        .forUpdate()
        .executeTakeFirst();
      if (!current) throw notFound('Product');

      const set: Record<string, unknown> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.category !== undefined) set.category = body.category || 'General';
      if (body.description !== undefined) set.description = body.description;
      if (body.imageUrl !== undefined) set.image_url = body.imageUrl;
      if (body.notes !== undefined) set.notes = body.notes;
      if (body.targetSellingPrice !== undefined) set.target_price = body.targetSellingPrice;
      if (body.costs?.labour !== undefined) set.labour = body.costs.labour;
      if (body.costs?.packaging !== undefined) set.packaging = body.costs.packaging;
      if (body.costs?.overhead !== undefined) set.overhead = body.costs.overhead;
      if (Object.keys(set).length > 0) {
        await trx
          .updateTable('products')
          .set({ ...set, updated_at: new Date() })
          .where('id', '=', id)
          .execute();
      }
      if (body.stage) await changeStage(trx, ledger, id, body.name ?? current.name, current.stage, body.stage);
      await recordAnalyticsEvent({
        eventType: 'action',
        eventName: body.stage && body.stage !== current.stage ? 'product.stage_transition' : 'product.update',
        userId: ctx.userId,
        workspaceId: ctx.workspaceId,
        metadata: {
          productId: id,
          name: body.name ?? current.name,
          fromStage: current.stage,
          toStage: body.stage ?? current.stage
        }
      }, trx);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

productsRouter.delete(
  '/:id',
  route(async (req, res) => {
    const a = auth(req);
    const id = parse(uuid, param(req, 'id'));
    const r = await db.deleteFrom('products').where('id', '=', id).where('workspace_id', '=', a.workspaceId).executeTakeFirst();
    if (Number(r.numDeletedRows) === 0) throw notFound('Product');
    res.status(204).end();
  })
);

// ── Discovery answers ──────────────────────────────────────────────────────

productsRouter.put(
  '/:id/answers/:key',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const question = QUESTIONS_BY_KEY.get(param(req, 'key'));
    if (!question || question.retired) throw notFound('Question');
    const normalised = normaliseAnswer(question, (req.body as { value?: unknown })?.value);
    if ('error' in normalised) throw badRequest(normalised.error);
    const { value } = normalised;
    validateSyncedQuestionValue(question, value);

    const result = await mutate(req, async (trx, ledger, ctx) => {
      const product = await assertProduct(trx, ctx.workspaceId, id);
      if (isAnswered(value)) {
        await trx
          .insertInto('answers')
          .values({ product_id: id, question_key: question.key, value: JSON.stringify(value), answered_by: ctx.userId, answered_at: new Date() })
          .onConflict((oc) =>
            oc.columns(['product_id', 'question_key']).doUpdateSet({ value: JSON.stringify(value), answered_by: ctx.userId, answered_at: new Date() })
          )
          .execute();
        await ledger.award('answer', `${id}:${question.key}`, question.xp, `Answered “${question.prompt}”`, product.id);

        if (question.syncsTo === 'targetSellingPrice' && typeof value === 'number') {
          await trx.updateTable('products').set({ target_price: value }).where('id', '=', id).execute();
        } else if (question.syncsTo === 'description' && typeof value === 'string') {
          await trx.updateTable('products').set({ description: value }).where('id', '=', id).execute();
        } else if (question.syncsTo === 'category' && typeof value === 'string') {
          await trx.updateTable('products').set({ category: value }).where('id', '=', id).execute();
        }

        // Answering a prerequisite question can unblock dependent work. Only
        // notify on a genuine first answer, checked against the stored row.
        const previous = await trx
          .selectFrom('answers')
          .select(['value'])
          .where('product_id', '=', id)
          .where('question_key', '=', question.key)
          .executeTakeFirst();
        await notifyUnblocked(trx, {
          workspaceId: ctx.workspaceId,
          actorId: ctx.userId,
          productId: id,
          completedKey: question.key,
          completedLabel: question.prompt,
          // answers.value is jsonb, so the driver already returns a parsed value.
          // Parsing it again turns any text answer into invalid JSON ("P", "M", …)
          // and would fail the whole save.
          wasAlreadyDone: Boolean(previous && isAnswered(previous.value as AnswerValue))
        });
      } else {
        await trx.deleteFrom('answers').where('product_id', '=', id).where('question_key', '=', question.key).execute();
      }
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

// ── Bill of materials ──────────────────────────────────────────────────────

productsRouter.put(
  '/:id/materials/:materialId',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const materialId = parse(uuid, param(req, 'materialId'));
    const { quantity } = parse(z.object({ quantity: z.coerce.number().positive('Quantity must be more than 0').max(1e6) }), req.body);
    const result = await mutate(req, async (trx, ledger, ctx) => {
      const product = await assertProduct(trx, ctx.workspaceId, id);
      await assertMaterial(trx, ctx.workspaceId, materialId);
      const { next } = await trx
        .selectFrom('product_materials')
        .select(sql<number>`coalesce(max(position), -1) + 1`.as('next'))
        .where('product_id', '=', id)
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('product_materials')
        .values({ product_id: id, material_id: materialId, quantity, position: next })
        .onConflict((oc) => oc.columns(['product_id', 'material_id']).doUpdateSet({ quantity }))
        .execute();
      await ledger.award('material_added', `${id}:${materialId}`, XP.materialAdded, 'Added a material to the bill of materials', product.id);
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

productsRouter.delete(
  '/:id/materials/:materialId',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const materialId = parse(uuid, param(req, 'materialId'));
    const result = await mutate(req, async (trx, ledger, ctx) => {
      await assertProduct(trx, ctx.workspaceId, id);
      await trx.deleteFrom('product_materials').where('product_id', '=', id).where('material_id', '=', materialId).execute();
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

// ── Tasks ──────────────────────────────────────────────────────────────────

productsRouter.post(
  '/:id/tasks',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const body = parse(taskFields.partial({ description: true, status: true, dueDate: true, position: true }), req.body);
    const result = await mutate(req, async (trx, ledger, ctx) => {
      const product = await assertProduct(trx, ctx.workspaceId, id);
      const { count } = await trx
        .selectFrom('tasks')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('product_id', '=', id)
        .executeTakeFirstOrThrow();
      if (count >= 500) throw conflict('This product already has 500 tasks');
      const { next } = await trx
        .selectFrom('tasks')
        .select(sql<number>`coalesce(max(position), 0) + 1`.as('next'))
        .where('product_id', '=', id)
        .executeTakeFirstOrThrow();
      const status = body.status ?? 'todo';
      const task = await trx
        .insertInto('tasks')
        .values({
          product_id: id,
          title: body.title,
          description: body.description ?? '',
          status,
          due_date: body.dueDate ?? null,
          position: body.position ?? next,
          completed_at: status === 'done' ? new Date() : null,
          updated_at: new Date()
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (status === 'done') await ledger.award('task_done', task.id, XP.taskCompleted, `Completed “${body.title}”`, product.id);
      await recordAnalyticsEvent({
        eventType: 'action',
        eventName: status === 'done' ? 'task.complete' : 'task.create',
        userId: ctx.userId,
        workspaceId: ctx.workspaceId,
        metadata: { productId: id, taskId: task.id, title: body.title, status }
      }, trx);
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.status(201).json(result);
  })
);

productsRouter.patch(
  '/:id/tasks/:taskId',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const taskId = parse(uuid, param(req, 'taskId'));
    const body = parse(taskFields.partial(), req.body);
    const result = await mutate(req, async (trx, ledger, ctx) => {
      await assertProduct(trx, ctx.workspaceId, id);
      const task = await trx.selectFrom('tasks').select(['id', 'title', 'status']).where('id', '=', taskId).where('product_id', '=', id).executeTakeFirst();
      if (!task) throw notFound('Task');
      const set: Record<string, unknown> = { updated_at: new Date() };
      if (body.title !== undefined) set.title = body.title;
      if (body.description !== undefined) set.description = body.description;
      if (body.dueDate !== undefined) set.due_date = body.dueDate;
      if (body.position !== undefined) set.position = body.position;
      if (body.status !== undefined && body.status !== task.status) {
        set.status = body.status;
        set.completed_at = body.status === 'done' ? new Date() : null;
        if (body.status === 'done') {
          await ledger.award('task_done', taskId, XP.taskCompleted, `Completed “${body.title ?? task.title}”`, id);
        }
        await recordAnalyticsEvent({
          eventType: 'action',
          eventName: body.status === 'done' ? 'task.complete' : 'task.update',
          userId: ctx.userId,
          workspaceId: ctx.workspaceId,
          metadata: { productId: id, taskId, title: task.title, status: body.status }
        }, trx);

        // Finishing a task can clear a blocker someone else is waiting on.
        if (body.status === 'done' && task.status !== 'done') {
          await notifyUnblocked(trx, {
            workspaceId: ctx.workspaceId,
            actorId: ctx.userId,
            productId: id,
            completedKey: taskId,
            completedLabel: task.title,
            wasAlreadyDone: false
          });
        }
      }
      await trx.updateTable('tasks').set(set).where('id', '=', taskId).execute();
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

productsRouter.delete(
  '/:id/tasks/:taskId',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const taskId = parse(uuid, param(req, 'taskId'));
    const result = await mutate(req, async (trx, ledger, ctx) => {
      await assertProduct(trx, ctx.workspaceId, id);
      const r = await trx.deleteFrom('tasks').where('id', '=', taskId).where('product_id', '=', id).executeTakeFirst();
      if (Number(r.numDeletedRows) === 0) throw notFound('Task');
      await touchProduct(trx, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

// ── Insights ("Improve it") ────────────────────────────────────────────────

async function insightInput(trx: Db, workspaceId: string, productId: string) {
  const [product, materials, suppliers, ws] = await Promise.all([
    loadProduct(trx, workspaceId, productId),
    loadMaterials(trx, workspaceId),
    loadSuppliers(trx, workspaceId),
    trx.selectFrom('workspaces').select('currency').where('id', '=', workspaceId).executeTakeFirstOrThrow()
  ]);
  return {
    product,
    materials: new Map(materials.map((m) => [m.id, m])),
    suppliers: new Map(suppliers.map((s) => [s.id, s])),
    currency: ws.currency as CurrencyCode
  };
}

productsRouter.get(
  '/:id/insights',
  route(async (req, res) => {
    const a = auth(req);
    const id = parse(uuid, param(req, 'id'));
    const input = await insightInput(db, a.workspaceId, id);
    res.json(a.isDemo ? rulesFor(input) : await insightsFor(input));
  })
);

productsRouter.post(
  '/:id/insights/apply',
  route(async (req, res) => {
    const id = parse(uuid, param(req, 'id'));
    const { insightId } = parse(z.object({ insightId: z.string().min(1).max(300) }), req.body);
    const result = await mutate(req, async (trx, ledger, ctx) => {
      const input = await insightInput(trx, ctx.workspaceId, id);
      // Re-derive suggestions server-side; never trust an action sent by the client.
      const insight = rulesFor(input).find((i) => i.id === insightId);
      if (!insight?.action) throw conflict('This suggestion is out of date. Refresh to see the latest ones.');
      const { action } = insight;
      if (action.type === 'switch_supplier') {
        await trx
          .updateTable('materials')
          .set({ unit_price: action.price, updated_at: new Date() })
          .where('id', '=', action.materialId)
          .where('workspace_id', '=', ctx.workspaceId)
          .execute();
      } else if (action.type === 'set_price') {
        await trx.updateTable('products').set({ target_price: action.price, updated_at: new Date() }).where('id', '=', id).execute();
      } else if (action.type === 'advance_stage') {
        const to = nextStage(input.product.stage);
        if (!to) throw conflict('This product is already at its final stage');
        await changeStage(trx, ledger, id, input.product.name, input.product.stage, to);
      } else {
        throw badRequest('This suggestion has nothing to apply');
      }
      await ledger.award('suggestion_applied', `${id}:${insight.id}`, XP.suggestionApplied, `Applied: ${insight.title}`, id);
      return (await ledger.evaluateProduct(id)).product;
    });
    res.json(result);
  })
);

const saveCadInput = z
  .object({
    filename: z.string().min(1).max(255),
    stlBase64: z.string().min(1),
    summary: z.string().max(300).optional()
  })
  .strict();
const nativeCadInput = z.object({ designId: uuid, revision: z.number().int().positive().max(2147483647) }).strict();

productsRouter.get(
  '/:id/cad-model',
  route(async (req, res) => {
    const a = auth(req);
    const productId = parse(uuid, param(req, 'id'));
    await assertProduct(db, a.workspaceId, productId);

    const model = await db
      .selectFrom('product_cad_models')
      .selectAll()
      .where('workspace_id', '=', a.workspaceId)
      .where('product_id', '=', productId)
      .executeTakeFirst();

    if (!model) {
      res.json({ model: null, revisions: [] });
      return;
    }

    const revisions = await db
      .selectFrom('product_cad_revisions')
      .select(['model_id', 'revision', 'byte_size', 'author_id', 'summary', 'created_at'])
      .where('model_id', '=', model.id)
      .orderBy('revision', 'desc')
      .limit(20)
      .execute();

    const result: ProductCadModel = {
      id: model.id,
      workspaceId: model.workspace_id,
      productId: model.product_id,
      ownerId: model.owner_id,
      filename: model.filename,
      format: model.format as 'stl' | 'obj' | 'step',
      fileSize: model.file_size,
      headRevision: model.head_revision,
      createdAt: model.created_at.toISOString(),
      updatedAt: model.updated_at.toISOString()
    };

    res.json({
      model: result,
      revisions: revisions.map((r) => ({
        revision: r.revision,
        byteSize: r.byte_size,
        authorId: r.author_id,
        summary: r.summary,
        createdAt: r.created_at.toISOString()
      }))
    });
  })
);

productsRouter.post(
  '/:id/cad-model',
  route(async (req, res) => {
    const productId = parse(uuid, param(req, 'id'));
    const body = parse(z.union([saveCadInput, nativeCadInput]), req.body);

    const result = await mutate(req, async (trx, ledger, ctx) => {
      // Serialize uploads and native exports, including the first revision.
      const product = await trx.selectFrom('products').select('name')
        .where('id', '=', productId).where('workspace_id', '=', ctx.workspaceId).forUpdate().executeTakeFirst();
      if (!product) throw notFound('Product');

      let filename: string;
      let buffer: Buffer;
      let summary: string;
      if ('designId' in body) {
        const saved = await sql<{ title: string; source: unknown }>`
          SELECT d.title, r.source FROM design_documents d JOIN design_revisions r ON r.document_id = d.id
          WHERE d.id = ${body.designId}::uuid AND d.product_id = ${productId}::uuid
            AND d.workspace_id = ${ctx.workspaceId}::uuid AND d.kind = 'model' AND r.revision = ${body.revision}
        `.execute(trx);
        const revision = saved.rows[0];
        if (!revision) throw notFound('Product design version');
        filename = `${revision.title}-v${body.revision}.stl`;
        buffer = Buffer.from(makeModelStl(parse(modelSourceSchema, revision.source)));
        summary = `Design Studio · ${revision.title} · version ${body.revision}`;
      } else {
        filename = body.filename;
        buffer = Buffer.from(body.stlBase64, 'base64');
        summary = body.summary || 'Imported STL';
      }
      if (buffer.length > 50 * 1024 * 1024) throw badRequest('STL file exceeds the 50MB limit');

      const existing = await trx
        .selectFrom('product_cad_models')
        .selectAll()
        .where('workspace_id', '=', ctx.workspaceId)
        .where('product_id', '=', productId)
        .executeTakeFirst();

      let modelId: string;
      let nextRevision: number;

      if (existing) {
        modelId = existing.id;
        nextRevision = existing.head_revision + 1;
        await trx
          .updateTable('product_cad_models')
          .set({
            filename,
            file_size: buffer.length,
            head_revision: nextRevision,
            updated_at: new Date()
          })
          .where('id', '=', modelId)
          .execute();
      } else {
        const inserted = await trx
          .insertInto('product_cad_models')
          .values({
            workspace_id: ctx.workspaceId,
            product_id: productId,
            owner_id: ctx.userId,
            filename,
            format: 'stl',
            file_size: buffer.length,
            head_revision: 1
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        modelId = inserted.id;
        nextRevision = 1;
      }

      await trx
        .insertInto('product_cad_revisions')
        .values({
          model_id: modelId,
          revision: nextRevision,
          stl_data: buffer,
          byte_size: buffer.length,
          author_id: ctx.userId,
          summary
        })
        .execute();

      await ledger.award('cad_model_saved', `${productId}:${nextRevision}`, 15, `Saved 3D model revision for ${product.name}`, productId);

      const updated = await trx
        .selectFrom('product_cad_models')
        .selectAll()
        .where('id', '=', modelId)
        .executeTakeFirstOrThrow();

      const out: ProductCadModel = {
        id: updated.id,
        workspaceId: updated.workspace_id,
        productId: updated.product_id,
        ownerId: updated.owner_id,
        filename: updated.filename,
        format: updated.format as 'stl' | 'obj' | 'step',
        fileSize: updated.file_size,
        headRevision: updated.head_revision,
        createdAt: updated.created_at.toISOString(),
        updatedAt: updated.updated_at.toISOString()
      };
      return out;
    });

    res.status(201).json({ model: result.data, xp: result.xp });
  })
);

productsRouter.get(
  '/:id/cad-model/download',
  route(async (req, res) => {
    const a = auth(req);
    const productId = parse(uuid, param(req, 'id'));
    await assertProduct(db, a.workspaceId, productId);

    const model = await db
      .selectFrom('product_cad_models')
      .selectAll()
      .where('workspace_id', '=', a.workspaceId)
      .where('product_id', '=', productId)
      .executeTakeFirst();

    if (!model) throw notFound('3D CAD model');

    const rawRev = req.query.revision ? parseInt(String(req.query.revision), 10) : model.head_revision;
    const targetRev = Number.isFinite(rawRev) && rawRev > 0 ? rawRev : model.head_revision;

    const rev = await db
      .selectFrom('product_cad_revisions')
      .selectAll()
      .where('model_id', '=', model.id)
      .where('revision', '=', targetRev)
      .executeTakeFirst();

    if (!rev) throw notFound(`3D CAD model revision ${targetRev}`);

    res.set({
      'Content-Type': 'model/stl',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(model.filename)}"`,
      'Content-Length': String(rev.byte_size),
      'Cache-Control': 'no-store'
    });
    res.end(rev.stl_data);
  })
);
