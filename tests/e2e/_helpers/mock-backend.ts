import type { Page } from '@playwright/test';
import { type AskMockState, installAskMock } from './mock-ask';
import { type ContactMock, type ContactMockState, installContactMock } from './mock-contact';
import { installLogMock, type LogMockState } from './mock-log';

export { MOCK_ASK_ANSWER } from './mock-ask';
export { type ChunkedAsk, installChunkedAsk } from './mock-chunked-ask';
export {
  type ContactMock,
  type ContactMockState,
  installContactMock,
  UUID_V4,
} from './mock-contact';
export { FORGET_RETRY_AFTER_S, type ForgetMock, fulfillForget } from './mock-log';

export type MockState = AskMockState &
  LogMockState & {
    contact?: ContactMockState;
  };

export type MockBackendOptions = { contactHold?: Promise<unknown> };

export type MockBackend = { contact: ContactMock };

export async function installMockBackend(
  page: Page,
  state: MockState = {},
  options: MockBackendOptions = {},
): Promise<MockBackend> {
  await installAskMock(page, state);
  const contact = await installContactMock(page, state, { hold: options.contactHold });
  await installLogMock(page, state);
  return { contact };
}
