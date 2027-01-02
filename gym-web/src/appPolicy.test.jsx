import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { POLICY_VERSION } from './policyVersion';
import PrivacyPolicy from './PrivacyPolicy';
import Terms from './Terms';

// The Swift and Kotlin apps show the policy and the terms too, from a copy in each. After changing one, write
// them again: npx vitest run src/appPolicy.test.jsx -u
const strong = { swift: (t) => `**${t}**`, kotlin: (t) => `<b>${t}</b>` };
const link = {
  swift: (t, href) => `[${t}](${href})`,
  kotlin: (t, href) => `<a href="${href}">${t}</a>`,
};

const words = (node, app) =>
  [...node.childNodes]
    .map((n) => {
      if (n.nodeName === 'STRONG') return strong[app](words(n, app));
      if (n.nodeName === 'A')
        return link[app](
          words(n, app),
          n.getAttribute('href').replace(/^\//, 'https://repnetic.app/'),
        );
      return n.textContent;
    })
    .join('');

function pageFor(app, Page) {
  const { container, unmount } = render(<Page />);
  // The first line is the date it changed: each app writes its own from `version`
  const [updated, ...parts] = container.querySelectorAll(
    'article > p, article > h2, article > ul > li',
  );
  const version = new Date(`${updated.textContent.replace('Last updated ', '')} UTC`);
  const blocks = parts.map((n) => ({ kind: n.nodeName.toLowerCase(), text: words(n, app) }));
  unmount();
  return { version: version.toISOString().slice(0, 10), blocks };
}

test.each([
  ['swift', '../../Repnetic/Repnetic/'],
  ['kotlin', '../../RepneticAndroid/app/src/main/res/raw/'],
])('the %s app has the policy and the terms as they are here', async (app, folder) => {
  const policy = pageFor(app, PrivacyPolicy);
  expect(policy.version).toBe(POLICY_VERSION); // what a member accepts
  await expect(`${JSON.stringify(policy, null, 1)}\n`).toMatchFileSnapshot(`${folder}privacy.json`);
  await expect(`${JSON.stringify(pageFor(app, Terms), null, 1)}\n`).toMatchFileSnapshot(
    `${folder}terms.json`,
  );
});
