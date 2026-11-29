import { adjustPoints } from "./point-ledger-service";
import { correctGame } from "@/features/games/game-service";
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { beforeAll,afterAll,describe,it,expect } from "vitest";
import { PrismaClient,type Prisma } from "@prisma/client";
import { assertConfiguredDatabaseTest } from "@/test/assert-db-test-config";
import { checkOutVisit,InvalidVisitTransitionError } from "@/features/visits/visit-service";
import { saveCouponGoal,saveYakumanDay,redeemPointCoupon,CheckoutPointError,readCheckoutCustomer,readPointReviewQueue,acknowledgePointReview } from "./checkout-service";
const enabled=process.env.RUN_CHECKOUT_POINTS_DB_TESTS==="true",db=new PrismaClient({log:[],errorFormat:"minimal"}),stores:string[]=[];
const ruleData={version:1,startingPoints:25000,returnPoints:30000,umaFirst:20,umaSecond:10,umaThird:-10,umaFourth:-20,okaTop:20,pointUnit:100,requiredTotal:100000,allowNegative:true,tieBreakRule:"POSITION_ASC",scorePrecision:1,roundingMode:"NONE"} as const;
async function fixture(consecutive=false){
  const store=await db.store.create({data:{name:"退店ポイントの架空店舗",timezone:"Asia/Tokyo"}});stores.push(store.id);
  const owner=await db.staff.create({data:{storeId:store.id,role:"OWNER",name:"架空OWNER",loginId:randomUUID(),passwordHash:"not-login"}}),staff=await db.staff.create({data:{storeId:store.id,role:"STAFF",name:"架空STAFF",loginId:randomUUID(),passwordHash:"not-login"}});
  const manager=await db.staff.create({data:{storeId:store.id,role:"MANAGER",name:"架空MANAGER",loginId:randomUUID(),passwordHash:"not-login"}});
  const previous=await db.businessDay.create({data:{storeId:store.id,label:"2026-11-17",timezone:"Asia/Tokyo",freeGamePriceYen:2500,closedByStaffId:owner.id,openedAt:new Date("2026-11-17T00:00:00Z"),closedAt:new Date("2026-11-17T08:00:00Z"),openedByStaffId:owner.id,requestKey:randomUUID()}});
  const day=await db.businessDay.create({data:{storeId:store.id,label:"2026-11-20",timezone:"Asia/Tokyo",openedAt:new Date("2026-11-20T00:00:00Z"),openedByStaffId:owner.id,requestKey:randomUUID(),freeGamePriceYen:2500}});
  const customers=[],visits=[];for(let n=0;n<4;n++){const c=await db.customer.create({data:{storeId:store.id,customerCode:"Q"+n,internalName:"架空客"+n}});customers.push(c);visits.push(await db.visit.create({data:{storeId:store.id,customerId:c.id,businessDayId:day.id,checkedInAt:new Date("2026-11-20T00:00:00Z")}}));}
  if(consecutive)await db.visit.create({data:{storeId:store.id,customerId:customers[0].id,businessDayId:previous.id,status:"CHECKED_OUT",checkedInAt:new Date("2026-11-17T00:00:00Z"),checkedOutAt:new Date("2026-11-17T07:00:00Z")}});
  const rule=await db.storeRule.create({data:{storeId:store.id,...ruleData}}),table=await db.mahjongTable.create({data:{storeId:store.id,name:"架空卓"}}),session=await db.tableSession.create({data:{storeId:store.id,mahjongTableId:table.id,businessDayId:day.id,storeRuleId:rule.id,status:"ENDED",startedAt:new Date("2026-11-20T00:00:00Z"),endedAt:new Date()}});
  return{store,owner,staff,managerActor:{storeId:store.id,staffId:manager.id,sessionVersion:0},day,customers,visits,rule,session,actor:{storeId:store.id,staffId:staff.id,sessionVersion:0},ownerActor:{storeId:store.id,staffId:owner.id,sessionVersion:0}};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
async function addGames(f:Fixture,n:number,tops:number){
  const offset=await db.game.count({where:{tableSessionId:f.session.id}});
  for(let i=0;i<n;i++){const ranks=i<tops?[1,2,3,4]:[2,1,3,4];await db.game.create({data:{storeId:f.store.id,tableSessionId:f.session.id,businessDayId:f.day.id,storeRuleId:f.rule.id,createdByStaffId:f.staff.id,sequenceNumber:offset+i+1,idempotencyKey:randomUUID(),ruleSnapshot:ruleData,freeGamePriceYen:2500,results:{create:f.customers.map((c,index)=>({customerId:c.id,visitId:f.visits[index].id,position:index+1,rank:ranks[index],finalPoints:null,scoreScaled:null}))}}});}
}
function goal(threshold=10){return{requestKey:randomUUID(),expectedRevision:0,threshold,title:"架空クーポン",description:"退店後に店員へ提示",isActive:true,reason:"架空の確認"};}
async function balance(f:Fixture){return(await db.pointLedgerEntry.aggregate({where:{storeId:f.store.id,customerId:f.customers[0].id},_sum:{delta:true}}))._sum.delta??0;}
describe.skipIf(!enabled)("checkout awards on isolated synthetic stores",()=>{
 beforeAll(async()=>{await assertConfiguredDatabaseTest(db);if(process.env.QR_TEST_BRANCH_ID!=="br-sparkling-resonance-birm52b9"||process.env.CHECKOUT_POINTS_ENABLED!=="true")throw Error("Isolated points test required");},30000);
 afterAll(async()=>{if(stores.length){await db.staff.updateMany({where:{storeId:{in:stores}},data:{isActive:false,sessionVersion:{increment:1}}});await db.store.updateMany({where:{id:{in:stores}},data:{isActive:false}});}await db.$disconnect();},30000);
 it("keeps the daily consecutive bonus at one point on the third day",async()=>{
  const f=await fixture(true);await checkOutVisit(db,f.visits[0].id,f.actor);
  const first=await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:f.store.id,visitId:f.visits[0].id}}});expect(first.breakdown).toEqual({visit:1,streak:1,fiveGames:0,tops:0,yakuman:0});
  await db.visit.updateMany({where:{storeId:f.store.id,businessDayId:f.day.id,status:"WAITING"},data:{status:"CHECKED_OUT",checkedOutAt:new Date("2026-11-20T08:00:00Z")}});
  await db.businessDay.update({where:{id:f.day.id},data:{closedAt:new Date("2026-11-20T08:00:00Z"),closedByStaffId:f.owner.id}});
  const third=await db.businessDay.create({data:{storeId:f.store.id,requestKey:randomUUID(),label:"2026-11-21",timezone:"Asia/Tokyo",openedAt:new Date("2026-11-21T00:00:00Z"),openedByStaffId:f.owner.id,freeGamePriceYen:2500}});
  const visit=await db.visit.create({data:{storeId:f.store.id,customerId:f.customers[0].id,businessDayId:third.id}});await checkOutVisit(db,visit.id,f.actor);
  const receipt=await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:f.store.id,visitId:visit.id}}});expect(receipt.breakdown).toEqual({visit:1,streak:1,fiveGames:0,tops:0,yakuman:0});expect(receipt.earnedPoints).toBe(2);expect(await balance(f)).toBe(4);
 },90000);
 it("awards all conditions only at checkout, issues once and never consumes points",async()=>{
  const f=await fixture(true);await addGames(f,10,3);const input=goal(10),id=await saveCouponGoal(db,input,f.ownerActor);expect(await saveCouponGoal(db,input,f.ownerActor)).toBe(id);
  await saveYakumanDay(db,{customerId:f.customers[0].id,businessDayId:f.day.id,requestKey:randomUUID(),expectedRevision:0,count:2,confirmed:true,reason:"架空の役満確認"},f.actor);
  expect(await balance(f)).toBe(0);await checkOutVisit(db,f.visits[0].id,f.actor);expect(await balance(f)).toBe(17);
  const receipt=await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:f.store.id,visitId:f.visits[0].id}}});expect(receipt.breakdown).toEqual({visit:1,streak:1,fiveGames:2,tops:3,yakuman:10});expect(await db.pointCoupon.count({where:{storeId:f.store.id}})).toBe(1);
  await expect(checkOutVisit(db,f.visits[0].id,f.actor)).rejects.toBeInstanceOf(InvalidVisitTransitionError);expect(await balance(f)).toBe(17);
  await saveCouponGoal(db,{...goal(20),id,expectedRevision:1,title:"変更後の特典"},f.ownerActor);expect((await db.pointCoupon.findFirstOrThrow({where:{storeId:f.store.id}})).title).toBe("架空クーポン");
  const data=await db.$transaction(tx=>readCheckoutCustomer(tx,{storeId:f.store.id,customerId:f.customers[0].id}));expect(data?.receipt?.earnedPoints).toBe(17);expect(JSON.stringify(data)).not.toContain("架空STAFF");
 },90000);
 it("adds only new five-game and top awards after re-entry and serializes duplicate checkout",async()=>{
  const f=await fixture();await addGames(f,5,1);await checkOutVisit(db,f.visits[0].id,f.actor);expect(await balance(f)).toBe(3);
  const next=await db.visit.create({data:{storeId:f.store.id,customerId:f.customers[0].id,businessDayId:f.day.id}});await addGames(f,5,1);
  const results=await Promise.allSettled([checkOutVisit(db,next.id,f.actor),checkOutVisit(db,next.id,f.actor)]);expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(await balance(f)).toBe(5);
  const receipt=await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:f.store.id,visitId:next.id}}});expect(receipt.breakdown).toEqual({visit:0,streak:0,fiveGames:1,tops:1,yakuman:0});
 },90000);
 it("preserves owner-only configuration, store boundaries, stale-version protection and inactive staff denial",async()=>{
  const f=await fixture(),other=await fixture();await expect(saveCouponGoal(db,goal(),f.actor)).rejects.toBeInstanceOf(CheckoutPointError);await expect(saveCouponGoal(db,goal(),f.managerActor)).rejects.toBeInstanceOf(CheckoutPointError);
  await expect(saveYakumanDay(db,{customerId:other.customers[0].id,businessDayId:f.day.id,requestKey:randomUUID(),expectedRevision:0,count:1,confirmed:true,reason:"拒否"},f.actor)).rejects.toBeInstanceOf(CheckoutPointError);
  await db.staff.update({where:{id:f.staff.id},data:{isActive:false}});await expect(checkOutVisit(db,f.visits[0].id,f.actor)).rejects.toBeInstanceOf(CheckoutPointError);expect((await db.visit.findUniqueOrThrow({where:{id:f.visits[0].id}})).status).toBe("WAITING");
 },90000);
 it("redeems once after checkout without changing points, with snapshots and foreign-customer rejection",async()=>{
  const f=await fixture();await saveCouponGoal(db,goal(1),f.ownerActor);await checkOutVisit(db,f.visits[0].id,f.actor);const coupon=await db.pointCoupon.findFirstOrThrow({where:{storeId:f.store.id}});
  await expect(redeemPointCoupon(db,{customerId:f.customers[1].id,couponId:coupon.id,requestKey:randomUUID()},f.actor)).rejects.toBeInstanceOf(CheckoutPointError);
  const input={customerId:f.customers[0].id,couponId:coupon.id,requestKey:randomUUID()};await redeemPointCoupon(db,input,f.actor);await redeemPointCoupon(db,input,f.actor);await expect(redeemPointCoupon(db,{...input,requestKey:randomUUID()},f.actor)).rejects.toBeInstanceOf(CheckoutPointError);expect(await balance(f)).toBe(1);
 },90000);
 it("leaves staff participation outside customer awards and flags reductions for owner review",async()=>{
  const f=await fixture();await db.customer.update({where:{id:f.customers[0].id},data:{participantStaffId:f.staff.id}});await checkOutVisit(db,f.visits[0].id,f.actor);expect(await balance(f)).toBe(0);
  const g=await fixture();await addGames(g,5,1);await checkOutVisit(db,g.visits[0].id,g.actor);
  const first=await db.game.findFirstOrThrow({where:{storeId:g.store.id},orderBy:{sequenceNumber:"asc"}});await correctGame(db,{gameId:first.id,idempotencyKey:randomUUID(),reason:"架空の着順訂正",inputMode:"RANK_ONLY",ranks:[{position:1,rank:2},{position:2,rank:1},{position:3,rank:3},{position:4,rank:4}]},g.ownerActor);
  const next=await db.visit.create({data:{storeId:g.store.id,customerId:g.customers[0].id,businessDayId:g.day.id}});await checkOutVisit(db,next.id,g.actor);
  expect((await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:g.store.id,visitId:next.id}}})).needsReview).toBe(true);expect(await balance(g)).toBe(3);
  const pending=await readPointReviewQueue(db,g.ownerActor);expect(pending.items.length).toBeGreaterThan(0);await expect(acknowledgePointReview(db,{reviewId:pending.items[0].id,customerId:g.customers[0].id,requestKey:randomUUID(),confirmed:true,reason:"拒否"},g.actor)).rejects.toBeInstanceOf(CheckoutPointError);
  await adjustPoints(db,{customerId:g.customers[0].id,requestKey:randomUUID(),expectedBalance:3,delta:-1,reason:"架空の訂正に対する責任者の減算"},g.ownerActor);
  for(const review of pending.items){const input={reviewId:review.id,customerId:g.customers[0].id,requestKey:randomUUID(),confirmed:true,reason:"ポイント調整を確認。発行済み特典は維持"};await acknowledgePointReview(db,input,g.managerActor);await acknowledgePointReview(db,input,g.managerActor);}
  expect((await readPointReviewQueue(db,g.ownerActor)).items).toHaveLength(0);
  const later=await db.visit.create({data:{storeId:g.store.id,customerId:g.customers[0].id,businessDayId:g.day.id}});g.visits[0]=later;await addGames(g,1,1);await checkOutVisit(db,later.id,g.actor);expect(await balance(g)).toBe(3);expect((await db.checkoutPointReceipt.findUniqueOrThrow({where:{storeId_visitId:{storeId:g.store.id,visitId:later.id}}})).earnedPoints).toBe(1);
 },90000);
 it("rolls checkout, ledger, coupons and receipts back when audit recording fails",async()=>{
  const f=await fixture();await saveCouponGoal(db,goal(1),f.ownerActor);
  const broken={$transaction:(fn:(tx:Prisma.TransactionClient)=>Promise<unknown>)=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){if(key==="auditLog")return{create:async()=>{throw Error("synthetic audit failure");}};const value=Reflect.get(target,key);return typeof value==="function"?value.bind(target):value;}})))};
  await expect(checkOutVisit(broken as unknown as Pick<PrismaClient,"$transaction">,f.visits[0].id,f.actor)).rejects.toThrow();
  expect((await db.visit.findUniqueOrThrow({where:{id:f.visits[0].id}})).status).toBe("WAITING");expect(await balance(f)).toBe(0);expect(await db.checkoutPointReceipt.count({where:{storeId:f.store.id}})).toBe(0);expect(await db.pointCoupon.count({where:{storeId:f.store.id}})).toBe(0);
 },90000);
});