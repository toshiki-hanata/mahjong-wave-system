BEGIN;
ALTER TABLE "Staff" ADD COLUMN "loginEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "StaffCustomerLink" (
 "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "staffId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "recordedByStaffId" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "StaffCustomerLink_pkey" PRIMARY KEY ("id"), CONSTRAINT "StaffCustomerLink_revision_check" CHECK ("revision">0)
);
CREATE UNIQUE INDEX "StaffCustomerLink_storeId_staffId_key" ON "StaffCustomerLink"("storeId","staffId");
CREATE UNIQUE INDEX "StaffCustomerLink_storeId_customerId_key" ON "StaffCustomerLink"("storeId","customerId");
ALTER TABLE "StaffCustomerLink" ADD CONSTRAINT "StaffCustomerLink_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCustomerLink" ADD CONSTRAINT "StaffCustomerLink_storeId_staffId_fkey" FOREIGN KEY ("storeId","staffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCustomerLink" ADD CONSTRAINT "StaffCustomerLink_storeId_customerId_fkey" FOREIGN KEY ("storeId","customerId") REFERENCES "Customer"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffCustomerLink" ADD CONSTRAINT "StaffCustomerLink_storeId_recordedByStaffId_fkey" FOREIGN KEY ("storeId","recordedByStaffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "StaffSetupRequest" (
 "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "actorStaffId" TEXT NOT NULL, "requestKey" VARCHAR(36) NOT NULL,
 "operation" VARCHAR(24) NOT NULL, "inputHash" VARCHAR(64) NOT NULL, "entityId" TEXT NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "StaffSetupRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffSetupRequest_storeId_requestKey_key" ON "StaffSetupRequest"("storeId","requestKey");
ALTER TABLE "StaffSetupRequest" ADD CONSTRAINT "StaffSetupRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffSetupRequest" ADD CONSTRAINT "StaffSetupRequest_storeId_actorStaffId_fkey" FOREIGN KEY ("storeId","actorStaffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- The app role cannot insert privileged or login-capable Staff rows.
-- This narrow, parameterized function can create only active non-login STAFF.
CREATE FUNCTION public.app_create_participant_staff(p_id text,p_store text,p_name text,p_hash text,p_actor text,p_version integer)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $function$
BEGIN
 IF p_id !~ '^[a-f0-9-]{36}$' OR char_length(p_name)<1 OR char_length(p_name)>80 OR p_name ~ '[[:cntrl:]]' OR p_hash !~ '^\$2[aby]\$12\$[./A-Za-z0-9]{53}$' THEN
  RAISE EXCEPTION 'Invalid participant input' USING ERRCODE='22023';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public."Staff" s JOIN public."Store" st ON st."id"=s."storeId" WHERE s."id"=p_actor AND s."storeId"=p_store AND s."role"='OWNER' AND s."isActive" AND s."loginEnabled" AND s."sessionVersion"=p_version AND st."isActive") THEN
  RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO public."Staff" ("id","storeId","name","loginId","passwordHash","role","isActive","loginEnabled","sessionVersion","createdAt","updatedAt")
 VALUES (p_id,p_store,p_name,'no-login-'||p_id,p_hash,'STAFF',true,false,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
 RETURN p_id;
END
$function$;
REVOKE ALL ON FUNCTION public.app_create_participant_staff(text,text,text,text,text,integer) FROM PUBLIC;
COMMIT;
