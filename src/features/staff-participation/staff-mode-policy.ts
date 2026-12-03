import { z } from "zod";
export const staffModesEnabled=()=>process.env.STAFF_CUSTOMER_VISITS_ENABLED==="true";
export class StaffSetupError extends Error{constructor(message="スタッフの設定を処理できません。最新の登録内容を確認してください。"){super(message);}}
const id=z.string().min(1).max(200),reason=z.string().trim().min(1).max(300);
export const staffDisplayName=z.string().max(240).transform(v=>v.normalize("NFKC").trim().replace(/\s+/gu," ")).pipe(z.string().min(1).max(80).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)));
export const createParticipantSchema=z.object({name:staffDisplayName,requestKey:z.uuid().transform(v=>v.toLowerCase()),reason,differentPersonConfirmed:z.boolean().default(false)}).strict();
export const linkStaffCustomerSchema=z.object({staffId:id,customerCode:z.string().trim().max(100),newCustomer:z.boolean(),expectedRevision:z.number().int().min(0),requestKey:z.uuid().transform(v=>v.toLowerCase()),confirmed:z.literal(true),reason}).strict().refine(v=>v.newCustomer?!v.customerCode:Boolean(v.customerCode),"既存会員番号か、新規会員の作成を選んでください。");

export const deactivateParticipantSchema=z.object({staffId:id,requestKey:z.uuid().transform(v=>v.toLowerCase()),reason,confirmed:z.literal(true)}).strict();
