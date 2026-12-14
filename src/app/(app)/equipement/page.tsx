import { createClient } from "@/lib/supabase/server";
import { getCurrentUserRoles } from "@/lib/auth/get-role";
import { getCategorieFFF, getSaisonStart } from "@/lib/categorie-fff";
import { parseDateOnly } from "@/lib/date";
import { saisonLabel } from "@/lib/saison-selection";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { fetchSaisonPaidTotals } from "@/lib/joueurs/paid-totals";
import {
  loadCommandes,
  loadPacks,
  loadRemises,
  loadStock,
} from "@/lib/equipements/data";
import { loadPaiements } from "@/lib/equipements/load-paiements";
import { etatPaiement } from "@/lib/equipements/paiement";
import { DistributionList } from "@/components/equipements/distribution-list";
import { StockPanel } from "@/components/equipements/stock-panel";
import { CommandesPanel } from "@/components/equipements/commandes-panel";
import { PacksPanel } from "@/components/equipements/packs-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default async function EquipementPage() {
  const supabase = await createClient();
  const { canWrite } = await getCurrentUserRoles();
  const saison = getSaisonStart();

  const { packs, error } = await loadPacks(supabase);
  if (error) {
    return (
      <div>
        <h1 className="text-2xl font-semibold">Équipement</h1>
        <p className="mt-4 text-destructive">
          Impossible de lire les équipements : {error}
        </p>
      </div>
    );
  }

  const [stock, remises, commandes, paidByPlayer, paiements, { data: players }] =
    await Promise.all([
      loadStock(supabase),
      loadRemises(supabase, saison),
      loadCommandes(supabase),
      fetchSaisonPaidTotals(supabase, saison),
      loadPaiements(supabase, saison),
      fetchAllRows((from, to) =>
        supabase
          .from("players")
          .select("id, nom, prenom, sexe, date_naissance, licence_price")
          .order("nom")
          .order("id")
          .range(from, to)
      ),
    ]);

  const rows = players.map((p) => ({
    id: p.id,
    nom: `${p.nom} ${p.prenom}`,
    categorie: getCategorieFFF(
      parseDateOnly(p.date_naissance),
      p.sexe as "M" | "F",
      saison
    ),
    ...etatPaiement({
      prix: Number(p.licence_price),
      paye: paidByPlayer.get(p.id) ?? 0,
      chequesAVenir: paiements.chequesAVenir.get(p.id) ?? 0,
      prelevementsPrevus: paiements.prelevementsPrevus.get(p.id) ?? 0,
    }),
  }));

  return (
    <div>
      <h1 className="text-2xl font-semibold">Équipement</h1>
      <p className="mt-2 mb-4 text-muted-foreground">
        Distribution et stocks — saison {saisonLabel(saison)}.
      </p>
      <Tabs defaultValue="distribution">
        <TabsList>
          <TabsTrigger value="distribution">Distribution</TabsTrigger>
          <TabsTrigger value="stock">Stock</TabsTrigger>
          <TabsTrigger value="commandes">Commandes</TabsTrigger>
          <TabsTrigger value="packs">Packs</TabsTrigger>
        </TabsList>
        <TabsContent value="distribution" className="mt-4">
          <DistributionList
            players={rows}
            packs={packs}
            stock={stock}
            remises={remises}
            canWrite={canWrite}
          />
        </TabsContent>
        <TabsContent value="stock" className="mt-4">
          <StockPanel packs={packs} stock={stock} canWrite={canWrite} />
        </TabsContent>
        <TabsContent value="commandes" className="mt-4">
          <CommandesPanel
            commandes={commandes}
            packs={packs}
            canWrite={canWrite}
          />
        </TabsContent>
        <TabsContent value="packs" className="mt-4">
          <PacksPanel packs={packs} canWrite={canWrite} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
