import Link from "next/link";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { getMaxKnownSaisonStart } from "@/lib/joueurs/seasons";
import { getSelectedSaisonStart } from "@/lib/saison-selection-cookie";
import { saisonLabel } from "@/lib/saison-selection";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import {
  DEFRAIEMENT_STATUT_LABEL,
  defraiementStatut,
  type DefraiementEtat,
} from "@/lib/joueurs/defraiement";
import { DeductButton } from "@/components/defraiements/deduct-button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const eur = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

type Row = DefraiementEtat & { nom: string };

export default async function DefraiementsPage() {
  const supabase = await createClient();
  const { canWrite } = await getCurrentUserRoles();
  const saison = await getSelectedSaisonStart(
    await getMaxKnownSaisonStart(supabase)
  );

  const [{ data: etats, error }, { data: players }] = await Promise.all([
    fetchAllRows<DefraiementEtat>((from, to) =>
      supabase
        .from("defraiement_etats")
        .select("*")
        .eq("saison_start", saison)
        .order("id")
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase.from("players").select("id, nom, prenom").order("id").range(from, to)
    ),
  ]);

  const names = new Map(
    (players ?? []).map((p) => [p.id, `${p.nom} ${p.prenom}`])
  );
  const byCoach = new Map<string, Row[]>();
  for (const etat of etats ?? []) {
    const rows = byCoach.get(etat.coach) ?? [];
    rows.push({ ...etat, nom: names.get(etat.player_id) ?? "—" });
    byCoach.set(etat.coach, rows);
  }
  const coaches = [...byCoach.entries()].sort(([a], [b]) => a.localeCompare(b));

  return (
    <div>
      <h1 className="text-2xl font-semibold">Défraiements</h1>
      <p className="mt-2 text-muted-foreground">
        Licences prises en charge par les coachs — saison {saisonLabel(saison)}.
      </p>

      {error && (
        <p className="mt-6 text-destructive">
          Impossible de lire les défraiements : {error.message}
        </p>
      )}
      {!error && coaches.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          Aucun défraiement. Note-le depuis la fiche d&apos;un joueur.
        </p>
      )}

      {coaches.map(([coach, rows]) => {
        const reste = rows.reduce((sum, r) => sum + Number(r.reste), 0);
        const deduit = rows.reduce((sum, r) => sum + Number(r.deduit), 0);
        return (
          <section key={coach} className="mt-6">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">{coach}</h2>
              <p className="text-sm text-muted-foreground">
                À déduire :{" "}
                <strong className="text-foreground">{eur.format(reste)}</strong>
                {" · "}Déjà déduit : {eur.format(deduit)}
              </p>
            </div>
            <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Joueur</TableHead>
                    <TableHead className="text-right">Licence</TableHead>
                    <TableHead className="text-right">Famille</TableHead>
                    <TableHead className="text-right">Déduit</TableHead>
                    <TableHead className="text-right">À déduire</TableHead>
                    <TableHead>Statut</TableHead>
                    {canWrite && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .sort((a, b) => a.nom.localeCompare(b.nom))
                    .map((r) => {
                      const statut = defraiementStatut(r);
                      return (
                        <TableRow key={r.id}>
                          <TableCell>
                            <Link
                              href={`/joueurs/${r.player_id}`}
                              className="hover:underline"
                            >
                              {r.nom}
                            </Link>
                          </TableCell>
                          <TableCell className="text-right">
                            {eur.format(Number(r.prix))}
                          </TableCell>
                          <TableCell className="text-right">
                            {eur.format(Number(r.couvert))}
                          </TableCell>
                          <TableCell className="text-right">
                            {eur.format(Number(r.deduit))}
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            {eur.format(Number(r.reste))}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                statut === "a_deduire" ? "outline" : "secondary"
                              }
                            >
                              {DEFRAIEMENT_STATUT_LABEL[statut]}
                            </Badge>
                          </TableCell>
                          {canWrite && (
                            <TableCell className="text-right">
                              {statut === "a_deduire" && (
                                <DeductButton
                                  defraiementId={r.id}
                                  coach={coach}
                                  amount={Number(r.reste)}
                                />
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
