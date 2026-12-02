import { _DataTable } from "@components/table/data-table";
import { useInventoryItemLevels } from "@hooks/api/inventory";
import { useDataTable } from "@hooks/use-data-table";
import { useLocationListTableColumns } from "./use-location-list-table-columns";
import { useLocationLevelTableQuery } from "./use-location-list-table-query";
import { useTranslation } from "react-i18next";

const PAGE_SIZE = 20;
// Two paged tables share the page, so each keeps its own query params.
const PREFIX = "loc";

export const ItemLocationListTable = ({
  inventory_item_id,
}: {
  inventory_item_id: string;
}) => {
  const { t } = useTranslation();
  const { searchParams, raw } = useLocationLevelTableQuery({
    pageSize: PAGE_SIZE,
    prefix: PREFIX,
  });

  const { inventory_levels, count, isLoading } = useInventoryItemLevels(
    inventory_item_id,
    {
      ...searchParams,
      fields: "*stock_locations",
    },
  );
  const columns = useLocationListTableColumns();

  const filteredLocationLevels = inventory_levels?.filter(
    (level) =>
      (level.stock_locations?.length ?? 0) > 0,
  );

  const { table } = useDataTable({
    data: filteredLocationLevels ?? [],
    columns,
    count,
    enablePagination: true,
    getRowId: (row) => row.id,
    pageSize: PAGE_SIZE,
    prefix: PREFIX,
  });

  return (
    <_DataTable
      table={table}
      columns={columns}
      pageSize={PAGE_SIZE}
      count={count}
      isLoading={isLoading}
      pagination
      prefix={PREFIX}
      queryObject={raw}
      noRecords={{
        title: t("inventory.locations.noRecordsTitle"),
        message: t("inventory.locations.noRecordsMessage"),
      }}
    />
  );
};
