import bell from './bell.wav';
import boathouse from './boathouse.svg';
import dawnImage from './dawn.svg';
import dawnMusic from './dawn.wav';
import door from './door.wav';
import lampRoom from './lamp-room.svg';
import shoreNight from './shore-night.svg';
import stairs from './stairs.svg';
import step from './step.wav';
import storm from './storm.wav';
import thunder from './thunder.wav';
import waves from './waves.wav';

/** Story asset ids mapped to the URLs Vite emits for the example build. */
export const assetUrls: Record<string, string> = {
  'shore-night': shoreNight,
  stairs,
  boathouse,
  'lamp-room': lampRoom,
  dawn: dawnImage,
  storm,
  'dawn-music': dawnMusic,
  bell,
  waves,
  step,
  door,
  thunder,
};

export function resolveAsset(asset: string): string {
  return assetUrls[asset] ?? asset;
}
