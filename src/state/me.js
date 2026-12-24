// The signed-in agent (/v1/intel/me, adapted) once it has answered; null
// before that or if it failed: whoever can't do without it asks again.
import { getMe } from '../api/intel.js';
import { adaptAgent } from '../adapter/model.js';
import { bus } from './bus.js';

let running = null;
export const me = {
  agent: null,
  // one request at a time, whoever asks; throws if it failed
  load() {
    return running ??= getMe().then((data) => { me.agent = adaptAgent(data); }).finally(() => { running = null; })
      .then(() => { bus.emit('agentLoaded'); });
  },
};
