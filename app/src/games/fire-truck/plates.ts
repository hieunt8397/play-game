import type { GameObjects, Scene } from 'phaser';
import { plateKey, VISUAL as V } from '../../content/games/fire-truck.ts';
import { ease, HEIGHT, part, WIDTH } from './choreography.ts';

const P = V.plates;

export function mattePlate(data: Uint8ClampedArray, width: number, height: number, station: boolean, moving: boolean): void {
  const skyLine = station ? P.skyClear.station : P.skyClear.rescue;
  for (let row = 0; row < height; row++) {
    const road = 1 - ease(part(row, P.roadFeatherTop, P.roadFeatherEnd));
    const sky = ease(part(row, skyLine, skyLine + P.skyFade));
    for (let column = 0; column < width; column++) {
      const index = (row * width + column) * P.pixelSize;
      const blue = ease(part(data[index + 2]! - data[index + 1]!, P.skyBlueStart, P.skyBlueEnd));
      const scene = (1 - blue) * sky + blue * Number(row >= skyLine + P.skyFade);
      const edge = moving ? ease(part(station ? width - 1 - column : column, 0, P.sideFeather)) : 1;
      data[index + P.alphaChannel] = data[index + P.alphaChannel]! * edge * road * scene;
    }
  }
}

/** Bake alpha once; the live camera moves opaque scenery with just the edges feathered. */
export class TravelPlate {
  private readonly moving: GameObjects.Image | undefined;
  private readonly settled: GameObjects.Image | undefined;
  private readonly keys: string[] = [];
  private readonly scene: Scene;

  constructor(scene: Scene, station: boolean) {
    this.scene = scene;
    const source = plateKey(station ? 'station-back' : 'rescue');
    if (!scene.textures.exists(source)) return;
    this.moving = this.make(source, station, true);
    this.settled = this.make(source, station, false);
  }

  private make(source: string, station: boolean, moving: boolean): GameObjects.Image | undefined {
    const textures = this.scene.textures;
    const key = `${source}.${moving ? 'travel' : 'settled'}`;
    const original = textures.get(source).getSourceImage();
    if (!original) return undefined;
    const texture = textures.createCanvas(key, WIDTH, HEIGHT);
    if (!texture) return undefined;
    this.keys.push(key);
    const ctx = texture.context;
    ctx.drawImage(original as CanvasImageSource, 0, 0, WIDTH, HEIGHT);
    const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT);
    mattePlate(pixels.data, WIDTH, HEIGHT, station, moving);
    ctx.putImageData(pixels, 0, 0);
    texture.refresh();
    return this.scene.add.image(0, 0, key).setOrigin(0).setDepth(V.depth.plate);
  }

  place(x: number, visible: boolean): void {
    const solid = 1 - ease(part(Math.abs(x), 0, P.settlePx));
    this.moving?.setVisible(visible && solid < 1).setX(x);
    this.settled?.setVisible(visible && solid > 0).setX(x).setAlpha(solid);
  }

  destroy(): void {
    for (const key of this.keys) this.scene.textures.remove(key);
    this.keys.length = 0;
  }
}
