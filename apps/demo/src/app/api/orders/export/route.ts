import { CSV_TYPE } from "@kikstart/filter-grid";

import { toProblemResponse } from "@/lib/grid-route";
import { exportOrdersCsv } from "@/core/orders/orders-export-server";

export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const csv = await exportOrdersCsv(params);
    return new Response(csv, { headers: { "content-type": CSV_TYPE } });
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
