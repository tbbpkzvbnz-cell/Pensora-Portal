-- Backfill the new intake markers for existing customers (same rules as recomputeIntakeStatus).
UPDATE "customers" c SET "intake_status" = 'rueckmeldung_erhalten', "updated_at" = now()
WHERE EXISTS (
  SELECT 1 FROM "applications" a
  WHERE a.customer_id = c.id AND a.phase = 'eingereicht'
    AND (a.outcome_status IN ('rueckmeldung_erhalten','konto_eroeffnet','kontoeroeffnung_nicht_moeglich')
         OR EXISTS (SELECT 1 FROM "response_documents" r WHERE r.application_id = a.id))
);--> statement-breakpoint
UPDATE "customers" c SET "intake_status" = 'link_versendet', "updated_at" = now()
WHERE c.intake_status NOT IN ('antrag_eingereicht','rueckmeldung_erhalten')
  AND EXISTS (
    SELECT 1 FROM "capture_links" l JOIN "applications" a ON a.id = l.application_id
    WHERE a.customer_id = c.id AND a.phase = 'entwurf' AND l.status = 'active' AND l.expires_at > now()
  );
