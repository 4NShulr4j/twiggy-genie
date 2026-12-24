import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { listOrders } from "@/lib/commerce/orders";
import { currentUser } from "@/lib/session";
import { AppHeader } from "../app-header";
import { OrderStatus } from "../genie/cards";

export default async function OrdersPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const orders = await listOrders(getDb(), user.id);

  return (
    <>
      <AppHeader profile={user.profile} current="orders" />
      <main className="page">
        <h1>Your orders</h1>
        {orders.length === 0 && (
          <p className="muted">
            No orders yet. <Link href="/genie">Ask Genie for something tasty.</Link>
          </p>
        )}
        {orders.map((order) => (
          <OrderStatus key={order.order_id} initial={order} />
        ))}
      </main>
    </>
  );
}
