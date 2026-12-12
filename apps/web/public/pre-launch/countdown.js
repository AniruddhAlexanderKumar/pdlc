const target = Date.parse(document.querySelector('#launch-date time').dateTime);
const countdown = document.querySelector('.countdown');
const expired = document.querySelector('.expired');
const numbers = Array.from(countdown.querySelectorAll('[data-unit]'));
const secondsPerUnit = [86_400, 3_600, 60, 1];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let timer;

function stopTimer() {
  window.clearTimeout(timer);
}

function syncCountdown() {
  stopTimer();
  const remaining = Math.max(0, target - Date.now());
  countdown.hidden = remaining === 0;
  expired.hidden = remaining > 0;
  if (!remaining || document.hidden) return;

  let seconds = Math.ceil(remaining / 1000);
  for (const [index, unit] of secondsPerUnit.entries()) {
    const number = numbers[index];
    const value = String(Math.floor(seconds / unit)).padStart(2, '0');
    seconds %= unit;
    if (number.textContent === value) continue;

    number.getAnimations().forEach((animation) => animation.cancel());
    if (number.textContent && !reduceMotion.matches) {
      number.animate([{ opacity: 0.64, transform: 'translateY(2px)' }, { opacity: 1, transform: 'none' }], {
        duration: 180,
        easing: 'ease-out'
      });
    }
    number.textContent = value;
  }
  timer = window.setTimeout(syncCountdown, remaining % 1000 || 1000);
}

document.addEventListener('visibilitychange', syncCountdown);
window.addEventListener('pageshow', syncCountdown);
window.addEventListener('pagehide', stopTimer);
syncCountdown();
