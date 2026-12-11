import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import styles from "./styles.module.css";

/** Shopify opens the app URL with ?shop=…: send the merchant to the embedded app. */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return null;
};

export default function Index() {
  return (
    <main className={styles.index}>
      <h1 className={styles.heading}>Tassi Delivery</h1>
      <p className={styles.text}>
        Ship your Shopify orders with Tassi: live rates at checkout, automatic shipments and tracking.
      </p>
      <a className={styles.link} href="https://tassi.pro">
        tassi.pro
      </a>
    </main>
  );
}
