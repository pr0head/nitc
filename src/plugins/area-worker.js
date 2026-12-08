import { planArea } from './area-planner.js';

self.onmessage = ({data:{ring,data,stock,mode,rules,deep,baseline}}) => {
  try {
    self.postMessage(planArea(ring,data,{available:(p)=>stock.get(p.id) ?? 0,mode,rules,deep,baseline,
      progress:(value)=>self.postMessage({progress:value})}));
  } catch {
    self.postMessage(null);
  }
};
