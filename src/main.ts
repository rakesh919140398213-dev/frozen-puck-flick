import { FrozenPuckGame3D } from './game3d';
import { ytPlayables } from './ytPlayables';

ytPlayables.installHealthHooks();

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    ytPlayables.logError();
    return;
  }
  const game = new FrozenPuckGame3D(canvas);
  await game.boot();
}

bootstrap().catch((err) => {
  ytPlayables.logError();
  console.error('Failed to initialize Frozen Puck Flick 3D:', err);
});
