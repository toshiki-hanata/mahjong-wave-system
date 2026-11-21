import { savedServiceSchema, ReportError } from "./policy";
export function serviceDetailText(value:unknown):string {
  if(value===null||value===undefined)return "旧記録：対象・件数は未記録";
  const parsed=savedServiceSchema.safeParse(value);if(!parsed.success)throw new ReportError("サービス料の保存内容を確認してください。");
  const d=parsed.data;return d.customerName+"（"+d.customerCode+"）／"+d.benefitLabel+"／"+d.quantity+"件×"+d.unitPriceYen.toLocaleString("ja-JP")+"円";
}
