BEGIN;
ALTER TABLE "Visit" ADD COLUMN "staffPrivate" BOOLEAN NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.app_create_participant_staff(p_id text,p_store text,p_name text,p_hash text,p_actor text,p_version integer)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $function$
BEGIN
 IF p_id !~ '^[a-f0-9-]{36}$' OR char_length(p_name)<1 OR char_length(p_name)>80 OR p_name ~ '[[:cntrl:]]' OR p_hash !~ '^\$2[aby]\$12\$[./A-Za-z0-9]{53}$' THEN
  RAISE EXCEPTION 'Invalid participant input' USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM public."Store" WHERE "id"=p_store AND "isActive" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM public."Staff" WHERE "storeId"=p_store)>=500 THEN RAISE EXCEPTION 'Participant limit reached' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public."Staff" s JOIN public."Store" st ON st."id"=s."storeId" WHERE s."id"=p_actor AND s."storeId"=p_store AND s."role"='OWNER' AND s."isActive" AND s."loginEnabled" AND s."sessionVersion"=p_version AND st."isActive") THEN
  RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO public."Staff" ("id","storeId","name","loginId","passwordHash","role","isActive","loginEnabled","sessionVersion","createdAt","updatedAt")
 VALUES (p_id,p_store,p_name,'no-login-'||p_id,p_hash,'STAFF',true,false,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
 INSERT INTO public."AuditLog" ("id","storeId","actorStaffId","action","entityType","entityId","metadata","createdAt")
 VALUES ('staff-created-'||p_id,p_store,p_actor,'STAFF_PARTICIPANT_CREATE_DB','Staff',p_id,jsonb_build_object('source','restricted-participant-function','role','STAFF','loginEnabled',false),CURRENT_TIMESTAMP);
 RETURN p_id;
END
$function$;
REVOKE ALL ON FUNCTION public.app_create_participant_staff(text,text,text,text,text,integer) FROM PUBLIC;
COMMIT;
