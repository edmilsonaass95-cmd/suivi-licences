import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { demandeSchema, demandeTotal } from "@/lib/demandes/schema";
import { DemandeCard } from "@/components/demandes/demande-card";
import { FormLink } from "@/components/demandes/form-link";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const dateTime = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

export default async function DemandesPage() {
  const supabase = await createClient();
  const { canWrite } = await getCurrentUserRoles();

  const [{ data: pending, error }, { data: done }, { data: players }] =
    await Promise.all([
      supabase
        .from("demandes_paiement")
        .select("id, created_at, payload")
        .eq("statut", "en_attente")
        .order("created_at")
        .limit(100),
      supabase
        .from("demandes_paiement")
        .select("id, payload, statut, traitee_par_nom, traitee_at, erreur")
        .neq("statut", "en_attente")
        .order("traitee_at", { ascending: false })
        .limit(20),
      fetchAllRows((from, to) =>
        supabase
          .from("players")
          .select("id, nom, prenom, date_naissance, remise_motif")
          .order("nom")
          .order("id")
          .range(from, to)
      ),
    ]);

  return (
    <div>
      <h1 className="text-2xl font-semibold">À valider</h1>
      <p className="mt-2 text-muted-foreground">
        Demandes de paiement envoyées par les familles. Rien n&apos;est
        enregistré sur les fiches avant validation.
      </p>
      <FormLink />

      {error && (
        <p className="mt-6 text-destructive">
          Impossible de lire les demandes : {error.message}
        </p>
      )}
      {!error && (pending ?? []).length === 0 && (
        <p className="mt-6 text-muted-foreground">Aucune demande en attente.</p>
      )}

      <div className="mt-6 space-y-4">
        {(pending ?? []).map((d) => {
          // Le formulaire est public : on ne fait confiance à aucun contenu.
          const parsed = demandeSchema.safeParse(d.payload);
          return (
            <DemandeCard
              key={d.id}
              id={d.id}
              recue={dateTime.format(new Date(d.created_at))}
              demande={parsed.success ? parsed.data : null}
              players={players ?? []}
              canWrite={canWrite}
            />
          );
        })}
      </div>

      {(done ?? []).length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Dernières traitées</h2>
          <ul className="divide-y rounded-xl bg-card text-sm shadow-sm ring-1 ring-foreground/10">
            {(done ?? []).map((d) => {
              const parsed = demandeSchema.safeParse(d.payload);
              const resume = parsed.success
                ? parsed.data.licencies
                    .map(
                      (l) =>
                        `${l.nom} ${l.prenom} (${eur.format(demandeTotal(l))})`
                    )
                    .join(", ")
                : "Demande illisible";
              return (
                <li key={d.id} className="px-4 py-2">
                  <p>
                    <strong>
                      {d.statut === "validee" ? "Validée" : "Refusée"}
                    </strong>{" "}
                    — {resume}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {d.traitee_at && dateTime.format(new Date(d.traitee_at))}
                    {d.traitee_par_nom && ` — ${d.traitee_par_nom}`}
                  </p>
                  {d.erreur && (
                    <p className="text-xs text-destructive">{d.erreur}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
