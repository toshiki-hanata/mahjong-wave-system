BEGIN;
CREATE FUNCTION public.app_deactivate_participant_staff(p_id text,p_store text,p_actor text,p_version integer)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $function$
BEGIN
 PERFORM 1 FROM public."Store" WHERE "id"=p_store AND "isActive" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public."Staff" s WHERE s."id"=p_actor AND s."storeId"=p_store AND s."role"='OWNER' AND s."isActive" AND s."loginEnabled" AND s."sessionVersion"=p_version) THEN
  RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public."Staff" WHERE "id"=p_id AND "storeId"=p_store AND "role"='STAFF' AND "isActive" AND NOT "loginEnabled" FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Participant administration denied' USING ERRCODE='42501'; END IF;
 IF EXISTS (SELECT 1 FROM public."Customer" c JOIN public."Visit" v ON v."storeId"=c."storeId" AND v."customerId"=c."id" WHERE c."storeId"=p_store AND c."participantStaffId"=p_id AND v."status" IN ('WAITING','PLAYING')) THEN
  RAISE EXCEPTION 'Participant still working' USING ERRCODE='22023';
 END IF;
 UPDATE public."Staff" SET "isActive"=false,"sessionVersion"="sessionVersion"+1,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=p_id AND "storeId"=p_store;
 INSERT INTO public."AuditLog" ("id","storeId","actorStaffId","action","entityType","entityId","metadata","createdAt")
 VALUES ('staff-deactivated-'||p_id,p_store,p_actor,'STAFF_PARTICIPANT_DEACTIVATE_DB','Staff',p_id,jsonb_build_object('source','restricted-participant-function','sessionsRevoked',true,'privateCustomerUnchanged',true),CURRENT_TIMESTAMP);
 RETURN p_id;
END
$function$;
REVOKE ALL ON FUNCTION public.app_deactivate_participant_staff(text,text,text,integer) FROM PUBLIC;
COMMIT;
