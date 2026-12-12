// Used only on packaged local panels. No API is exposed to the page or ChatGPT.
import { ipcRenderer } from 'electron';

const send = (action: string) => ipcRenderer.send('control', action);

window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach((button) => {
    button.addEventListener('click', () => send(button.dataset.action!));
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) send('close');
  });
  const pet = document.querySelector<HTMLElement>('#pet');
  if (pet) {
    let down = false;
    pet.addEventListener('pointerenter', () => send('enter'));
    pet.addEventListener('pointerleave', () => {
      if (!down) send('leave');
    });
    pet.addEventListener('contextmenu', (event) => event.preventDefault());
    pet.addEventListener('pointerdown', (event) => {
      if (event.button === 2 || (event.button === 0 && event.ctrlKey)) {
        event.preventDefault();
        if (!down) send('pet-menu');
        return;
      }
      if (event.button !== 0) return;
      down = true;
      pet.setPointerCapture(event.pointerId);
      send('down');
    });
    pet.addEventListener('pointermove', () => {
      if (down) send('move');
    });
    const release = (event: PointerEvent) => {
      if (!down) return;
      down = false;
      send(event.type === 'pointerup' ? 'up' : 'cancel');
      if (!pet.contains(document.elementFromPoint(event.clientX, event.clientY))) send('leave');
    };
    pet.addEventListener('pointerup', release);
    pet.addEventListener('lostpointercapture', release);
    for (const state of ['motion', 'drag', 'attached', 'badge']) {
      ipcRenderer.on(state, (_, on: boolean) => pet.classList.toggle(state, on));
    }
    ipcRenderer.on('activity', (_, name: string) => {
      pet.dataset.activity = name;
    });
    ipcRenderer.on('reaction', (_, name: string) => {
      pet.dataset.reaction = name;
    });
  }
  const notice = document.querySelector<HTMLButtonElement>('.notice');
  if (notice) {
    notice.addEventListener('pointerenter', () => send('enter'));
    notice.addEventListener('pointerleave', () => send('leave'));
    ipcRenderer.on('notice', (_, label: string, preview: boolean) => {
      document.getElementById('notice-label')!.textContent = label;
      if (!preview) return;
      document.body.classList.add('preview');
      notice.querySelector('img')?.remove();
      const bounds = notice.getBoundingClientRect();
      ipcRenderer.send(
        'notice-size',
        Math.ceil(bounds.width + 2 * bounds.x),
        Math.ceil(bounds.height + 2 * bounds.y),
      );
    });
    ipcRenderer.on('notice-anchor', (_, x: number, below: boolean) => {
      notice.style.setProperty('--anchor', x - notice.offsetLeft + 'px');
      notice.classList.toggle('below', below);
    });
  }
  ipcRenderer.on('connection-error', (_, message: string) => {
    document.getElementById('error')!.textContent = message;
    document.getElementById('failure')!.hidden = !message;
  });
});
