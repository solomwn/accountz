import { getIncomeSourcesData } from "@/app/income-sources-actions";
import { IncomeSourcesView } from "@/components/income-sources/income-sources-view";
import { getLocalDateString } from "@/lib/format";

export default async function IncomeSourcesPage({
  searchParams,
}: {
  searchParams?: { period?: string };
}) {
  // Default: the current month. "all" = all time.
  const period = searchParams?.period ?? getLocalDateString().slice(0, 7);
  const data = await getIncomeSourcesData(period === "all" ? null : period);

  return <IncomeSourcesView data={data} period={period} />;
}
