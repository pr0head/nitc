// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('photo arcs follow highlight settings but eligible cards always show the notice', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const server = await createServer({
    configFile: false,
    envFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    mode: 'production',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  t.after(() => server.close());
  const { adaptPortal, adaptPortalDetail } = await server.ssrLoadModule('/src/adapter/model.js');
  const { styleFn, TOP_COLOR, BOT_COLOR, ARC_OPTS, userMarkFn } = await server.ssrLoadModule('/src/map/highlight.js');
  const { photoRewardNotice } = await server.ssrLoadModule('/src/ui/photo-reward.js');
  const { prefs } = await server.ssrLoadModule('/src/state/prefs.js');
  assert.ok(ARC_OPTS.some(([key]) => key === 'photo'));
  assert.equal(TOP_COLOR, '#b061ff');
  assert.equal(BOT_COLOR, '#ff9f40');
  for (const faction of ['blue', 'green', 'neutral']) {
    for (const value of [true, false, undefined, null, 1, 'true']) {
      const raw = { id: 'test-portal', faction, position: { latitude: 55.75, longitude: 37.62 } };
      if (value !== undefined) raw.photo_reward_available = value;
      const portal = adaptPortal(raw);
      assert.equal(portal.photoRewardAvailable, value === true);
      assert.equal(adaptPortalDetail(raw).photoRewardAvailable, value === true);
      for (const [top, bottom] of [['photo', 'none'], ['none', 'photo'], ['photo', 'photo'], ['none', 'none']]) {
        const config = { top, bottom, text: 'none' };
        prefs.set({ highlight: config });
        const notice = photoRewardNotice(portal);
        if (value === true) {
          assert.match(notice, />\u{1f4f7} Требуется обновить фото<\/button>/u);
          assert.match(notice, /data-tip="[^"]*\+500 AP\./);
          assert.doesNotMatch(notice, /\shidden(?:[\s>]|=)/);
        } else assert.equal(notice, '');
        const style = styleFn(config);
        if (top === 'none' && bottom === 'none') assert.equal(style, null);
        else assert.deepEqual(style(portal), {
          top: top === 'photo' && value === true ? TOP_COLOR : null,
          bot: bottom === 'photo' && value === true ? BOT_COLOR : null,
          text: '',
        });
        assert.equal(userMarkFn(config), null);
      }
    }
  }
});
