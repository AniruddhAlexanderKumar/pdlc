export const PROJECT_DESTINATIONS = ['journey', 'design', 'orbit'] as const;
export type ProjectDestination = typeof PROJECT_DESTINATIONS[number];

export interface ProjectResume {
  destination: ProjectDestination;
  stepId: string | null;
  accessedAt: string;
}

export interface PersonalProject {
  id: string;
  key: string;
  name: string;
  description: string;
  originalIdea: string;
  archivedAt: string | null;
  updatedAt: string;
  createdAt: string;
  productId: string | null;
  source: 'ai' | 'template' | null;
  resume: ProjectResume | null;
}
