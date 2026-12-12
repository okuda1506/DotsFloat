import type { Rectangle, Point } from 'electron';

export const sizes = {
  compact: { width: 374, height: 360 },
  small: { width: 360, height: 480 },
  medium: { width: 440, height: 600 },
  large: { width: 600, height: 760 },
};
export type Size = keyof typeof sizes;
export const limits = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function fit(area: Rectangle, rect: Rectangle): Rectangle {
  const width = Math.min(area.width, rect.width);
  const height = Math.min(area.height, rect.height);
  return {
    width,
    height,
    x: limits(Math.round(rect.x), area.x, area.x + area.width - width),
    y: limits(Math.round(rect.y), area.y, area.y + area.height - height),
  };
}

export function initial(area: Rectangle, side: number, point?: Point) {
  return fit(area, {
    width: side,
    height: side,
    x: point?.x ?? area.x + area.width - side - 24,
    y: point?.y ?? area.y + area.height - side - 20,
  });
}

export function beside(area: Rectangle, pet: Rectangle, size: { width: number; height: number }) {
  const gap = 8;
  const left = pet.x - area.x;
  const right = area.x + area.width - pet.x - pet.width;
  const above = pet.y - area.y;
  const below = area.y + area.height - pet.y - pet.height;
  const rect = {
    ...size,
    x: pet.x + (pet.width - size.width) / 2,
    y: pet.y + pet.height - size.height,
  };
  if (Math.max(left, right) >= size.width + gap || Math.max(above, below) < size.height + gap) {
    rect.x = left >= right ? pet.x - size.width - gap : pet.x + pet.width + gap;
  } else {
    rect.y = above >= below ? pet.y - size.height - gap : pet.y + pet.height + gap;
  }
  return fit(area, rect);
}

// Place the panel above the mascot, aligned to the nearer side of the work area.
export function chatBounds(
  area: Rectangle,
  pet: Rectangle,
  size: { width: number; height: number },
) {
  const center = pet.x + pet.width / 2;
  const right = center > area.x + area.width / 2;
  const x = right ? center - size.width + 50 : center - 50;
  if (pet.y - area.y >= size.height) return fit(area, { ...size, x, y: pet.y - size.height });
  const below = pet.y + pet.height;
  if (area.y + area.height - below >= size.height) return fit(area, { ...size, x, y: below });
  return beside(area, pet, size);
}
