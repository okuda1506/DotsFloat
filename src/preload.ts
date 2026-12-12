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
    pet.addEventListener('pointerdown', (event) => {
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
  ipcRenderer.on('notice', (_, label: string) => {
    document.getElementById('notice-label')!.textContent = label;
  });
  ipcRenderer.on(
    'status',
    (_, state: { match: boolean; label: string; error: string; state: string }) => {
      const byId = (id: string) => document.getElementById(id)!;
      byId('name').textContent = state.match ? 'Park' : 'Dots';
      byId('status').textContent = state.label;
      byId('error').textContent = state.error;
      byId('failure').hidden = !state.error;
      byId('status').dataset.state = state.state;
      byId('status').title = state.state === 'loaded' ? '登録したページを表示中' : state.label;
    },
  );
});
