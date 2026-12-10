import { createRainWorkerHost, type RainWorkerMessage } from './rain-draw';

const handle = createRainWorkerHost(self, (message) => self.postMessage(message));
self.addEventListener('message', (event: MessageEvent<RainWorkerMessage>) => handle(event.data));
