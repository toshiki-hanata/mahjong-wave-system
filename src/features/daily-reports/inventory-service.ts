import "server-only";
import { type Prisma,type PrismaClient } from "@prisma/client";
import { authorizeReportOwner,contextDate,mutate,requireReportDay,type ReportActor } from "./service";
import { ReportError } from "./policy";
import { productInput,stockInput,voidStockInput,signedStockQuantity,validateStockTimeline } from "./inventory-policy";
export async function reportProducts(db:PrismaClient,actor:ReportActor){return db.$transaction(async tx=>{await authorizeReportOwner(tx,actor);const rows=await tx.dailyReportProduct.findMany({where:{storeId:actor.storeId},orderBy:[{isActive:"desc"},{name:"asc"},{id:"asc"}],take:501});if(rows.length>500)throw new ReportError("商品の上限を超えています。");return rows;});}
export async function saveReportProduct(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=productInput.parse(raw);return mutate(db,actor,"PRODUCT_SAVE",input,input.requestKey,async tx=>{
  const old=input.id?await tx.dailyReportProduct.findFirst({where:{storeId:actor.storeId,id:input.id}}):null;if(input.id&&(!old||old.revision!==input.expectedRevision))throw new ReportError("商品が変更されています。画面を更新してください。");
  if(input.isActive&&await tx.dailyReportProduct.count({where:{storeId:actor.storeId,name:input.name,isActive:true,...(old?{id:{not:old.id}}:{})}}))throw new ReportError("同じ名前の有効な商品があります。区別できる名前にしてください。");
  if(!old&&await tx.dailyReportProduct.count({where:{storeId:actor.storeId}})>=500)throw new ReportError("商品の登録上限です。");
  const data={name:input.name,category:input.category,unitPriceYen:input.unitPriceYen,targetQuantity:input.targetQuantity,isActive:input.isActive};
  const row=old?await tx.dailyReportProduct.update({where:{id:old.id},data:{...data,revision:{increment:1}}}):await tx.dailyReportProduct.create({data:{...data,storeId:actor.storeId}});
  return{id:row.id,before:old?{name:old.name,category:old.category,unitPriceYen:old.unitPriceYen,targetQuantity:old.targetQuantity,isActive:old.isActive}:null,after:{...data,reason:input.reason}};
 });
}
async function activeMoves(tx:Prisma.TransactionClient,actor:ReportActor,productId:string){const moves=await tx.dailyReportStockMove.findMany({where:{storeId:actor.storeId,productId,voidedAt:null},orderBy:[{occurredAt:"asc"},{createdAt:"asc"},{id:"asc"}],take:10001});if(moves.length>10000)throw new ReportError("商品履歴の検証上限です。記録を省略せず停止しました。");return moves;}
export async function recordReportStock(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=stockInput.parse(raw);return mutate(db,actor,"STOCK_CREATE",input,input.requestKey,async tx=>{
  const day=await requireReportDay(tx,actor,input.businessDayId),product=await tx.dailyReportProduct.findFirst({where:{storeId:actor.storeId,id:input.productId,isActive:true}});
  if(!product||product.revision!==input.expectedRevision)throw new ReportError("商品/在庫が変更されています。画面を更新してください。");
  const occurredAt=contextDate(input.occurredAtLocal,day.timezone,day);if(occurredAt<day.openedAt||(day.closedAt&&occurredAt>day.closedAt))throw new ReportError("在庫の日時は対象の営業開始から終了までにしてください。");
  const prior=await activeMoves(tx,actor,product.id);if(validateStockTimeline(prior)!==product.stockQuantity)throw new ReportError("保存済みの在庫残を照合する必要があります。");
  if(await tx.dailyReportStockMove.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=2000)throw new ReportError("この営業日の商品明細上限です。");
  if(prior.length>=10000)throw new ReportError("商品履歴の上限です。");
  const amountYen=input.kind==="SALE"?input.quantity*input.unitPriceYen:0;
  if(input.kind==="SALE"&&await tx.dailyReportCashEntry.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=2000)throw new ReportError("入出金明細の上限です。");
  const cash=input.kind==="SALE"?await tx.dailyReportCashEntry.create({data:{storeId:actor.storeId,businessDayId:day.id,kind:product.category==="DRINK"?"DRINK_SALE":"OTHER_SALE",amountYen,description:product.name+"／"+input.quantity+"個×"+input.unitPriceYen+"円（商品明細参照）",occurredAt}}):null;
  const row=await tx.dailyReportStockMove.create({data:{storeId:actor.storeId,businessDayId:day.id,productId:product.id,productName:product.name,category:product.category,kind:input.kind,quantity:input.quantity,signedQuantity:signedStockQuantity(input.kind,input.quantity),unitPriceYen:input.unitPriceYen,amountYen,cashEntryId:cash?.id,description:input.description,occurredAt}});
  const balance=validateStockTimeline([...prior,row]);await tx.dailyReportProduct.update({where:{id:product.id},data:{stockQuantity:balance,revision:{increment:1}}});
  return{id:row.id,after:{productId:product.id,kind:row.kind,quantity:row.quantity,amountYen,cashEntryId:cash?.id??null,balance,description:row.description}};
 });
}
export async function voidReportStock(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=voidStockInput.parse(raw);return mutate(db,actor,"STOCK_VOID",input,input.requestKey,async tx=>{
  await requireReportDay(tx,actor,input.businessDayId);const row=await tx.dailyReportStockMove.findFirst({where:{storeId:actor.storeId,businessDayId:input.businessDayId,id:input.entryId}});if(!row||row.voidedAt)throw new ReportError("取消済み、または対象の商品明細を確認できません。");
  const product=await tx.dailyReportProduct.findFirstOrThrow({where:{storeId:actor.storeId,id:row.productId}});if(product.revision!==input.expectedRevision)throw new ReportError("在庫が変更されています。画面を更新してください。");const prior=await activeMoves(tx,actor,product.id);if(validateStockTimeline(prior)!==product.stockQuantity)throw new ReportError("保存済みの在庫残を照合してください。");
  const balance=validateStockTimeline(prior.filter(m=>m.id!==row.id)),voidedAt=new Date();if(row.cashEntryId){const cash=await tx.dailyReportCashEntry.findFirst({where:{storeId:actor.storeId,id:row.cashEntryId,voidedAt:null}});if(!cash||cash.amountYen!==row.amountYen)throw new ReportError("販売と入金の記録を照合してください。");await tx.dailyReportCashEntry.update({where:{id:cash.id},data:{voidedAt,voidReason:input.reason}});}
  await tx.dailyReportStockMove.update({where:{id:row.id},data:{voidedAt,voidReason:input.reason}});await tx.dailyReportProduct.update({where:{id:product.id},data:{stockQuantity:balance,revision:{increment:1}}});return{id:row.id,before:{productId:product.id,kind:row.kind,quantity:row.quantity,amountYen:row.amountYen},after:{voided:true,balance,reason:input.reason}};
 });
}
export async function readReportInventory(tx:Prisma.TransactionClient,actor:ReportActor,day:{id:string;openedAt:Date;closedAt:Date|null}){
 const[products,moves,opening]=await Promise.all([
  tx.dailyReportProduct.findMany({where:{storeId:actor.storeId},orderBy:[{category:"asc"},{name:"asc"},{id:"asc"}],take:501}),
  tx.dailyReportStockMove.findMany({where:{storeId:actor.storeId,businessDayId:day.id},orderBy:[{occurredAt:"asc"},{createdAt:"asc"},{id:"asc"}],take:2001}),
  tx.dailyReportStockMove.groupBy({by:["productId"],where:{storeId:actor.storeId,voidedAt:null,occurredAt:{lt:day.openedAt}},_sum:{signedQuantity:true}}),
 ]);
 if(products.length>500||moves.length>2000)throw new ReportError("商品/在庫の出力上限を超えました。");const rows=products.map(product=>{const list=moves.filter(m=>m.productId===product.id&&!m.voidedAt),sum=(kind:string)=>list.filter(m=>m.kind===kind).reduce((n,m)=>n+m.quantity,0),open=opening.find(o=>o.productId===product.id)?._sum.signedQuantity??0,invalid=list.some(m=>m.occurredAt<day.openedAt||Boolean(day.closedAt&&m.occurredAt>day.closedAt));
 return{...product,openingQuantity:invalid?null:open,receivedQuantity:sum("IN"),soldQuantity:sum("SALE"),usedQuantity:sum("USE"),wastedQuantity:sum("WASTE"),adjustmentQuantity:sum("ADJUST_IN")-sum("ADJUST_OUT"),closingQuantity:invalid?null:open+list.reduce((n,m)=>n+m.signedQuantity,0),salesYen:list.reduce((n,m)=>n+m.amountYen,0),periodInvalid:invalid,hadActivity:list.length>0};});
 return{products,rows:rows.filter(p=>p.isActive||p.hadActivity||p.stockQuantity!==0||p.openingQuantity!==0),moves};
}
