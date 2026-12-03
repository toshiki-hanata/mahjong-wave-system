import "server-only";
import type { Prisma } from "@prisma/client";
import { staffModesEnabled } from "./staff-mode-policy";
/** Caller holds the Store lock. Existing customer/profile identity is never rewritten. */
export async function linkedPersonHasOtherOpenVisit(tx:Prisma.TransactionClient,storeId:string,customer:{id:string;participantStaffId:string|null}){
 if(!staffModesEnabled())return false;
 const link=customer.participantStaffId?await tx.staffCustomerLink.findUnique({where:{storeId_staffId:{storeId,staffId:customer.participantStaffId}},select:{staffId:true,customerId:true}}):await tx.staffCustomerLink.findUnique({where:{storeId_customerId:{storeId,customerId:customer.id}},select:{staffId:true,customerId:true}});
 if(!link)return false;
 const opposite=customer.participantStaffId?link.customerId:(await tx.customer.findFirst({where:{storeId,participantStaffId:link.staffId},select:{id:true}}))?.id;
 if(!opposite||opposite===customer.id)return false;
 return Boolean(await tx.visit.findFirst({where:{storeId,customerId:opposite,status:{in:["WAITING","PLAYING"]}},select:{id:true}}));
}

export async function isStaffPrivateCustomer(tx:Prisma.TransactionClient,storeId:string,customerId:string){if(!staffModesEnabled())return false;return Boolean(await tx.staffCustomerLink.findUnique({where:{storeId_customerId:{storeId,customerId}},select:{id:true}}));}
