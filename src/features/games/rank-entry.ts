export function selectRankPosition(current:Readonly<Record<number,string>>,rank:number,position:string):Record<number,string>{
  const next={...current};if(![1,2,3,4].includes(rank)||!["","1","2","3","4"].includes(position))return next;
  const previous=next[rank]??"",other=position?[1,2,3,4].find(r=>r!==rank&&next[r]===position):undefined;next[rank]=position;if(other)next[other]=previous;
  const first=[next[1],next[2],next[3]];if(first.every(Boolean)&&new Set(first).size===3)next[4]=["1","2","3","4"].find(p=>!first.includes(p))!;
  return next;
}
