import { CONTACT_FORM_SELECTOR, openContactFromMenu } from '@/tests/e2e/_helpers/contact-journey';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { expect, test } from '@/tests/e2e/_helpers/test';

const FILLED_NAME = 'Test Person';
const FILLED_EMAIL = 'test.person@example.com';
const ADDRESS = {
  fields: [
    { name: 'NAME_FULL', value: FILLED_NAME },
    { name: 'NAME_FIRST', value: 'Test' },
    { name: 'NAME_LAST', value: 'Person' },
    { name: 'EMAIL_ADDRESS', value: FILLED_EMAIL },
    { name: 'COMPANY_NAME', value: 'Example Corp' },
    { name: 'ADDRESS_HOME_COUNTRY', value: 'US' },
    { name: 'ADDRESS_HOME_LINE1', value: '1 Example Street' },
    { name: 'ADDRESS_HOME_CITY', value: 'Springfield' },
    { name: 'ADDRESS_HOME_ZIP', value: '12345' },
  ],
};

const NAME_LABEL = /name:/i;
const NAME_SELECTOR = 'input[name="name"]';
const EMAIL_LABEL = /email:/i;

test.use({ channel: 'chromium' });

test('the browser address autofill leaves the honeypot empty', async ({ page }) => {
  await page.goto('/');
  const form = await openContactFromMenu(page);
  await waitForHydration(page, CONTACT_FORM_SELECTOR);
  const name = form.getByRole('textbox', { name: NAME_LABEL });
  await name.focus();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Autofill.enable');
  await cdp.send('Autofill.setAddresses', { addresses: [ADDRESS] });

  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: NAME_SELECTOR,
  });
  const { node } = await cdp.send('DOM.describeNode', { nodeId });

  await cdp.send('Autofill.trigger', { fieldId: node.backendNodeId, address: ADDRESS });
  await expect(name).toHaveValue(FILLED_NAME);

  const honeypot = form.getByTestId('contact-honeypot');
  await expect(honeypot).toHaveValue('');
  await expect(form.getByRole('textbox', { name: EMAIL_LABEL })).toHaveValue(FILLED_EMAIL);
  await expect(honeypot).toBeHidden();
});
