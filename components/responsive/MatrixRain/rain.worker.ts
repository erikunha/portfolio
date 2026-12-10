import { createRainWorkerHost, type RainWorkerMessage } from './rain-draw';

const handle = createRainWorkerHost(self);
self.addEventListener('message', (event: MessageEvent<RainWorkerMessage>) => handle(event.data));
