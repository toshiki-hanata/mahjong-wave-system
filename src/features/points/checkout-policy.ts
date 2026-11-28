import { z } from "zod";
export const POINT_KEYS = ["visit","streak","fiveGames","tops","yakuman"] as const;
export type PointParts = Record<(typeof POINT_KEYS)[number],number>;
export const pointPartsSchema = z.object({visit:z.number().int().min(0),streak:z.number().int().min(0),fiveGames:z.number().int().min(0),tops:z.number().int().min(0),yakuman:z.number().int().min(0)});
export const MAX_POINTS = 2147483647;
export function pointTargets(input:{consecutive:boolean;games:number;tops:number;yakuman:number}):PointParts {
  if(![input.games,input.tops,input.yakuman].every(n=>Number.isSafeInteger(n)&&n>=0)||input.tops>input.games)throw Error("Invalid point counters");
  return {visit:1,streak:input.consecutive?1:0,fiveGames:Math.floor(input.games/5),tops:input.tops,yakuman:input.yakuman*5};
}
export function pointDifference(target:PointParts,previous:PointParts) {
  const breakdown={} as PointParts;let points=0,needsReview=false;
  for(const key of POINT_KEYS){if(!Number.isSafeInteger(target[key])||!Number.isSafeInteger(previous[key])||target[key]<0||previous[key]<0)throw Error("Invalid point history");needsReview ||= target[key]<previous[key];breakdown[key]=Math.max(0,target[key]-previous[key]);points+=breakdown[key];}
  if(!Number.isSafeInteger(points)||points>MAX_POINTS)throw Error("Point limit exceeded");
  return {breakdown,points,needsReview};
}
const id=z.string().min(1).max(200),reason=z.string().trim().min(1).max(300),text=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v),"使用できない文字があります。");
export const couponGoalInput=z.object({id:id.optional(),requestKey:z.uuid(),expectedRevision:z.number().int().min(0),threshold:z.number().int().min(1).max(MAX_POINTS),title:text(80),description:z.string().trim().max(500),isActive:z.boolean(),reason});
export const yakumanDayInput=z.object({customerId:id,businessDayId:id,requestKey:z.uuid(),expectedRevision:z.number().int().min(0),count:z.number().int().min(0).max(1000),confirmed:z.literal(true),reason});
export const redeemCouponInput=z.object({customerId:id,couponId:id,requestKey:z.uuid()});
export const emptyPointParts=():PointParts=>({visit:0,streak:0,fiveGames:0,tops:0,yakuman:0});
export const acknowledgePointReviewInput=z.object({reviewId:id,customerId:id,requestKey:z.uuid(),confirmed:z.literal(true),reason});
