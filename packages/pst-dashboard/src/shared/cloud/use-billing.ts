import type { BillingStatus, DeviceLogin } from "@pstdio/sdk/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";

const paymentCheckMs = 3000;

interface BillingOptions {
  enabled?: boolean;
  /** The person pays in the browser now, so look for the result. */
  waiting?: boolean;
  staleTime?: number;
}

const billingScope = (login?: DeviceLogin) => {
  const runtime = getRuntimeCollections();
  const expected = login && { accountId: login.accountId, managerOrigin: login.managerOrigin };
  const queryKey = ["account-billing", runtime.id, expected?.managerOrigin, expected?.accountId];
  return { billing: getRuntimeApiClient(runtime).account.billing, expected, queryKey };
};

/** The subscription of the signed-in person. `data` is null when the Cloud service has no payments. */
export const useBilling = (login?: DeviceLogin, { enabled = true, waiting, staleTime }: BillingOptions = {}) => {
  const { billing, expected, queryKey } = billingScope(login);
  return useQuery({
    queryKey,
    queryFn: ({ signal }) => billing.status({ signal, expected }),
    enabled: enabled && Boolean(login),
    staleTime,
    refetchInterval: waiting ? paymentCheckMs : false,
    networkMode: "always",
    retry: false,
  });
};

export const openPaymentPage = ({ url }: { url: string }) => {
  window.open(url, "_blank", "noopener,noreferrer");
};

export const boughtSeats = ({ lines }: BillingStatus) => lines.find(({ kind }) => kind === "seat")?.count ?? 0;

const seatCostsScope = (login: DeviceLogin, seats: number) => {
  const { billing, expected, queryKey } = billingScope(login);
  return {
    queryKey: [...queryKey, "seats", seats],
    queryFn: ({ signal }: { signal?: AbortSignal }) => billing.quoteSeats(seats, { signal, expected }),
  };
};

/** What this many seats cost. The payment provider works it out, because it depends on the days that are left. */
export const useSeatCosts = (login: DeviceLogin, seats: number, enabled: boolean) =>
  useQuery({
    ...seatCostsScope(login, seats),
    enabled,
    gcTime: 0,
    networkMode: "always",
    retry: false,
  });

export const useSeatChange = (login: DeviceLogin) => {
  const { t } = useTranslation("projects");
  const { billing, expected, queryKey } = billingScope(login);
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    /** `shown` is what the person agreed to pay now. */
    async mutationFn({ seats, shown }: { seats: number; shown: number }) {
      // A new period can start while the amount is on the screen, and then the same seats cost more.
      const costs = seatCostsScope(login, seats);
      const latest = await costs.queryFn({});
      if (latest.dueNow > shown) {
        queryClient.setQueryData(costs.queryKey, latest);
        throw new Error(t("plan.amountChanged", { defaultValue: "The amount changed. Check it before you pay." }));
      }
      return billing.setSeats(seats, expected);
    },
    onSuccess({ status, url }) {
      queryClient.setQueryData(queryKey, status);
      if (url) openPaymentPage({ url });
    },
    // The number of seats or the next payment can be different from what the person saw.
    onError: () => queryClient.invalidateQueries({ queryKey, exact: true }),
  });
};

/** Both pages belong to the payment provider and open in the browser. */
export const usePaymentPages = (login: DeviceLogin) => {
  const { billing, expected } = billingScope(login);
  return {
    checkout: useMutation({
      networkMode: "always",
      mutationFn: (seats: number) => billing.checkout(seats, expected),
      onSuccess: openPaymentPage,
    }),
    portal: useMutation({
      networkMode: "always",
      mutationFn: () => billing.portal(expected),
      onSuccess: openPaymentPage,
    }),
  };
};

export const useCancellation = (login: DeviceLogin) => {
  const { billing, expected, queryKey } = billingScope(login);
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (cancel: boolean) => billing.setCancellation(cancel, expected),
    onSuccess: (status) => queryClient.setQueryData(queryKey, status),
  });
};

/** Amounts and terms come from the payment provider. This only writes them in the person's language. */
export const useBillingFormat = () => {
  const { i18n } = useTranslation();
  return {
    price(status: BillingStatus, amount: number) {
      const currency = { style: "currency", currency: status.currency } as const;
      const digits = new Intl.NumberFormat(i18n.language, currency).resolvedOptions().maximumFractionDigits ?? 0;
      const value = amount / 10 ** digits;
      const whole = Number.isInteger(value) && { minimumFractionDigits: 0 };
      return new Intl.NumberFormat(i18n.language, { ...currency, ...whole }).format(value);
    },
    date: (date: string) => new Date(date).toLocaleDateString(i18n.language, { day: "numeric", month: "long" }),
  };
};
