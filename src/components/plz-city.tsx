"use client";

import { useRef, useState } from "react";
import { Field, Input } from "./ui";

/**
 * Swiss postal codes (official Swiss Post directory, see public/plz-ch.json) → localities.
 * Loaded once on first use, so pages without an address form don't pay for it.
 */
let plzData: Promise<Record<string, string[]>> | null = null;
function loadPlz() {
  plzData ??= fetch("/plz-ch.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => {
      plzData = null; // retry next time
      return {};
    });
  return plzData;
}

/**
 * PLZ + Ort inputs: entering a 4-digit PLZ fills in the locality automatically.
 * Several localities for one PLZ → the first is filled in, the others can be picked with one click.
 * The locality always stays editable, and a manually typed locality is never overwritten.
 */
export function PlzCityFields({
  defaultPlz = "",
  defaultCity = "",
  errors = {},
  required,
  cityLabel = "Ort",
  plzClassName,
  cityClassName,
}: {
  defaultPlz?: string;
  defaultCity?: string;
  errors?: { postalCode?: string; city?: string };
  required?: boolean;
  cityLabel?: string;
  plzClassName?: string;
  cityClassName?: string;
}) {
  const cityRef = useRef<HTMLInputElement>(null);
  const autoValue = useRef<string | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [unknown, setUnknown] = useState(false);

  const setCity = (name: string) => {
    if (!cityRef.current) return;
    cityRef.current.value = name;
    autoValue.current = name;
  };

  const onPlz = async (raw: string) => {
    const plz = raw.replace(/\D/g, "");
    if (plz.length !== 4) {
      setOptions([]);
      setUnknown(false);
      return;
    }
    const places = (await loadPlz())[plz] ?? [];
    setUnknown(places.length === 0);
    setOptions(places.length > 1 ? places : []);
    const current = cityRef.current?.value.trim() ?? "";
    // Only fill if the field is empty or still holds our own earlier suggestion.
    if (places.length > 0 && (current === "" || current === autoValue.current)) setCity(places[0]);
  };

  return (
    <>
      <div className={plzClassName}>
        <Field label="PLZ" required={required} error={errors.postalCode}>
          <Input
            name="postalCode"
            defaultValue={defaultPlz}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={4}
            required={required}
            onChange={(e) => void onPlz(e.target.value)}
            onFocus={() => void loadPlz()}
          />
        </Field>
      </div>
      <div className={cityClassName}>
        <Field label={cityLabel} required={required} error={errors.city} hint={unknown ? "PLZ nicht im Verzeichnis gefunden. Bitte Ort selbst eintragen." : undefined}>
          <Input
            ref={cityRef}
            name="city"
            defaultValue={defaultCity}
            autoComplete="address-level2"
            required={required}
            onInput={() => (autoValue.current = null)}
          />
        </Field>
        {options.length > 1 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs" aria-label="Orte zu dieser PLZ">
            <span className="text-muted">Mehrere Orte zu dieser PLZ:</span>
            {options.map((o) => (
              <button key={o} type="button" onClick={() => setCity(o)} className="rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-brand-700 hover:bg-brand-100">
                {o}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
