// Original two-pose vector for the winter postcard. The shared face must read at map scale.
// Shape, not a glow, separates the sprite from either basemap.
const head = `
  <g stroke="#243323" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
    <!-- A swept-back cap, not a second pointy ear. -->
    <path d="M31 27C29 16 24 11 19 13c-3 1-5 5-7 9-4-10 0-19 9-21 7-2 14 2 22 2 12-1 22 4 25 16l-7 9z" fill="#ad383a"/>
    <path d="M15 12c4-8 12-7 18-4 6 3 12 3 18 2-4 4-10 5-18 2-6-3-12-5-18 0z" fill="#df6050" stroke="none"/>
    <path d="M32 13c5 4 7 8 7 12m13-11c6 0 9 2 12 6" fill="none" stroke="#812e35" stroke-width="1.45"/>
    <!-- A narrow forehead opens into two broad, feathered cheeks. -->
    <path d="M35 21c7-5 22-6 28-2 7 4 8 11 10 16 3 1 5-1 8-3 0 3-1 5-3 7l5-1c-1 4-4 7-9 10 2 0 3 0 5-1-3 5-8 7-16 8-4 1-8 4-10 7-2-2-3-3-4-3l1 3c-4-2-6-3-8-6-11-1-18-5-22-11 3 1 5 1 7 1-4-3-7-7-7-10 3 2 5 3 8 3-3-3-4-6-4-9 3 3 5 3 7 3 0-4 2-9 4-12z" fill="#8fba46"/>
    <path d="M25 36c3 3 7 3 11 3-2-4-2-8 1-12l10-4-12 1-4 8-6-2zM22 44c6 2 12 2 16 0 4 7 12 13 22 12l-8 5-6-5c-10-2-18-5-24-12z" fill="#5f8c3d" stroke="none"/>
    <path d="M31 40c5 3 10 2 13-1 5 3 10 5 15 3 7-4 13-6 20-5-4 5-6 11-16 14-9 3-19 0-26-6z" fill="#b5cf5d" stroke="none"/>
    <path d="M34 22l1-4c3-2 5-3 8-2 2-3 5-3 8-2 4-3 7-2 9-1 3-1 7 0 8 3 3 0 5 3 4 6l-2 4c-2-2-4-2-6-2-1 2-4 2-6 1-2 2-5 3-8 1-3 2-6 3-9 2-2 2-4 3-7 2l-5 2c-2-4-1-8 1-10z" fill="#eae5c9"/>
    <path d="M31 28l4-1m6-4-2 3m11-5-1 3m14-6 3 2" fill="none" stroke="#bcb9a0" stroke-width="1.15"/>
    <path d="M8 18c1-3 4-4 6-2 3-1 5 1 5 4 3 2 2 5-1 6-1 4-5 4-7 2-3 1-5-1-5-4-2-2 0-5 2-6z" fill="#eae5c9"/>
    <!-- Mismatched lids, amber sclera and small russet irises. -->
    <path d="M37 32q8-1 17 4c-2 4-6 5-11 3-4-1-6-4-6-7zM59 35c4-4 8-6 13-7-1 6-4 10-9 10-2 0-3-1-4-3z" fill="#f3d16f" stroke-width="1.25"/>
    <path d="M48 34.8l3.3 1.1-.6 2.4c-.5 1.5-2.9 1.3-3-.3zM65.5 31.7l3.1-1.6-.9 4c-.4 2.1-2.9 2.4-3 .3z" fill="#9d4928" stroke="none"/>
    <path d="M48.8 35.9l.1 1.7m17.9-4.9-.5 1.7" fill="none" stroke="#2b3020" stroke-width="1.15"/>
    <path d="M31.5 27c4 1.3 7.6.1 11.6 1.8 4.7 2.1 7.4 5.3 12 5.7l-1.1 2.9c-7.5-1.1-9.4-5.3-15-6.1-4 .2-6.1-1-7.5-4.3zM58 34.1c4.2-5.1 8.9-8.6 15.9-10.2-.5 2-2 3.8-4.8 5.1-3.1 1.3-6.8 4.3-9 7.1z" fill="#384b2b" stroke="none"/>
    <path d="M52.5 40.3c1.9-2.9 6.1-2.9 9.1-1.3-1.1 2.7-4.1 4.9-5.4 4.6-.9-.4-2.6-1.8-3.7-3.3z" fill="#34452c" stroke-width=".8"/>
    <path d="M55.2 39.6l3.4-.5" fill="none" stroke="#799356" stroke-width=".8"/>
    <!-- Broad upturned smile, a raised hook on only one side. -->
    <path d="M32.5 41.8c3.4 1.9 5.4 1.8 7.2 1m-4.6.7c4.7 4.9 12.8 9.6 20.8 8.5 7.5-1 13.2-6.2 17.4-12.4m-3 1c2.2-2.1 4.4-2.6 6.8-2.5" fill="none" stroke="#304323" stroke-width="1.9"/>
    <path d="M45 51.8c4.2 2.6 9.6 3.7 14.2 2.1m3.3-8.7c2.4-.6 4.5-1.8 6.3-3.2" fill="none" stroke="#759546" stroke-width="1.1"/>
  </g>`;

const peekBody = `
  <g stroke="#2b3426" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <!-- One bent arm with a pointed index raised into the light. -->
    <path d="M49 55q10-2 18-11l7 6q-7 13-20 17z" fill="#a93835"/>
    <path d="M67 46q4-1 5-6 3 0 5 3l2 4-2 3-2-1-2 3-5-3z" fill="#e8e1c3"/>
    <path d="M73 43c.5-4 3.1-9.4 2.8-16-.2-4.7-2.9-9.5-3.7-14.4-.3-1.9.4-3.7 1.4-5.2 1 4.6 3.1 9.4 5.4 12.2 0-2.9 1-4.3 2.4-5.3l.2 8.9c1.1-1.6 2.8-2.8 4.7-3.5-.9 4.1-1.9 6.6-4.3 10.1-.7 5.4-.7 10.5-4.6 14.8z" fill="#93b84b"/>
    <path d="M74.5 11.9q1.2 7 4.7 12m.7 4.4 1.7-3.8" fill="none" stroke="#637d3a" stroke-width="1"/>
    <path d="M22 73c-1-7 1-15 7-21l13-4 14 4c7 5 8 13 5 21l-10 1-5-1-5 2-7-2-9 1z" fill="#b64038"/>
    <path d="M24 70q2-9 9-13l9-2-5 11 3 6z" fill="#903137" stroke="none"/>
    <path d="M32 51l4-4 17 1 5 5 4 1-3 3-4-1-3 4-4-2-4 1-3-3-4 0z" fill="#e9e3ca"/>
    <path d="M23 70c-4-4-8-3-11-.3L6 74l4 .8 5-1.8-3.5 3.5 5.5-.6 4-3 1.7 1z" fill="#9dbe51"/>
    <path d="M46 63l-.8 5" fill="none" stroke="#852e31" stroke-width="1.2"/>
  </g>`;

const strideBody = `
  <g stroke="#243323" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
    <!-- A clear pocket of negative space between trailing shin and coat. -->
    <path d="M39 54l8.4 3.8c-5.1 6.6-11.9 12.4-18.8 13.8-3.2.6-5.1-.8-7-3.1L11 56.9c-1.3-1.4-2.5-2-4.1-1.9l-3.7.6c1.2-2.9 3.8-5.5 7.1-5.3 2.6.3 4.7 2.1 6.2 4.1l10.9 10c4.6-1.6 8.4-5.4 11.6-10.4z" fill="#658c40"/>
    <path d="M44.7 54.6c8.5 1.1 15.2 5.4 22.2 8.8 1.6.7 1.9 2.7.6 4.3l-6.8 7c5.4.3 10.4 1.2 15.1-.5-2.9 4-8.5 5.8-15.5 5.1l-6.6-.4c-1.6-.3-2.1-1.8-1.1-3.1l8.4-9-21-5.6z" fill="#9abb4d"/>
    <path d="M27.8 63.8l4.7-2.6m26.2 9.2 4.8-5.4m-5.3 11.7c4.1.7 8.4 1.1 12.3.8" fill="none" stroke="#587739" stroke-width="1.2"/>
    <path d="M43 40c-5-3-10-3-14 1l-8 7-9-6-3 5c5 6 10 9 14 7l13-8 6 3z" fill="#9f3735"/>
    <path d="M11 40l2 .1 3.2 2.6-.4 2.7-3.6 3.1-2.8-1-2 .2.7-3.7z" fill="#e2ddc0"/>
    <path d="M10.8 41.9l-4.7-5.4-3.9-2c2.3-.9 4.2.2 6.8 1.8l-1.4-5.4c2.2 1 3.3 3.7 4.1 6.3l1.5-2.3c.9 3.6 0 5.4-2.4 7z" fill="#9bbd54"/>
    <path d="M47 36q11-1 15 6c1.6 4.5-2.4 7.5-7.5 10.3-.9 4.2-.7 7.6-1.6 10.2-8.3 2-16.3-.2-24.8-4.2 4.5-4.4 5.5-9 8.3-13.6 2.7-4.4 6.1-6.8 10.6-8.7z" fill="#b54239"/>
    <path d="M31.7 57.8q9 5.3 19.8 3.9l2.4-3.7c-8.2.8-13.5-.7-19.8-5z" fill="#923435" stroke="none"/>
    <path d="M29.2 55.8q11.6 5.3 24.7 4.2l-.3 4-4 .4-3.1-.9-3.4.2-3.4-1.4-3.7-.1-3.3-2.3-3.7-.5z" fill="#e7dfc2"/>
    <path d="M48 38l4.7-2.6 9.3 4.9 1.1 3.7-3 .2-2.3 2.3-3-1.7-3 .7-1.4-3-2.7-.5z" fill="#eae4c8"/>
  </g>`;

const stridePaw = `
  <g stroke="#2e3727" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M51 46c1.6-3.2 5.7-4.4 8.7-2l4.3 5.5 7.6-1 2.3 4.7-10 3c-2 .6-4-.4-5.3-1.9l-6.8-4.8z" fill="#bc4940"/>
    <path d="M69 48.5l4.8-2.3 3 2.5-.3 2.1 1 2.4-2.5 1.2-3.2-.9z" fill="#efe9cf"/>
    <path d="M75.2 48.7c3.9-3.2 7.2-4 10.4-4.3l5 .6c-2 .7-4.4 1.5-7.4 2.2l-3 2.3 7.7.1c-1.4 1.9-4.3 2.2-7.9 2.6L76.5 54z" fill="#a2c153"/>
  </g>`;

export function grinchSprite(pose) {
  const running = pose === 'run';
  // The hand of the peeking pose points toward the spark. On the run the
  // face leads the shoulders; the raised back heel stays clear of the coat.
  return running
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 94 85" aria-hidden="true" focusable="false" data-grinch="run">${strideBody}<g transform="translate(11 -6) rotate(4 46 35) scale(.83)">${head}</g>${stridePaw}</svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 94 82" aria-hidden="true" focusable="false" data-grinch="peek">${peekBody}<g transform="translate(-4 1) scale(.95)">${head}</g></svg>`;
}
