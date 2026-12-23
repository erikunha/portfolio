import { describeContactStorageContract } from './contact-store.contract';
import { createFakeContactStore } from './contact-store.fake';
import type { ContactMessage } from './outbox';

const FIRST_RECEIVED_MS = Date.parse('2026-10-24T02:00:00.000Z');

describeContactStorageContract('the in-memory store', async () => {
  const fake = createFakeContactStore();
  return {
    store: fake.store,
    forgetMessage: async (msgId) => fake.forgetMessage(msgId),
    seedOutbox: async (count) => {
      for (let index = 0; index < count; index++) {
        const receivedAt = new Date(FIRST_RECEIVED_MS + index).toISOString();
        const message: ContactMessage = {
          name: 'Visitor',
          email: 'visitor@example.com',
          message: 'Hello',
          receivedAt,
        };
        await fake.store.saveMessage(`seeded-${index}`, message);
        await fake.store.enqueue(`seeded-${index}`, receivedAt);
      }
    },
    close: async () => undefined,
  };
});
