/**
 * Provider-neutral payment layer for collecting the Duosell fee. Only this folder talks to providers;
 * the database holds the rules (what to charge, when, retries, what is paid). Card numbers never reach Duosell.
 */
export type ChargeRequest = { chargeId: string; invoiceId: string; amountMinor: number; currency: string; tokenRef: string; idempotencyKey: string;
  /** The payment request being paid: the fee and its VAT are documented in full; an offset needs separate documents. */
  invoice?: { feeMinor: number; vatMinor: number; offsetMinor: number } };
/** `document`: some providers (Morning) issue the tax invoice-receipt in the same call as the charge. */
export type ChargeResult = { ok: true; providerRef: string; document?: IssuedDocument } | { ok: false; providerRef?: string; code: string; message: string;
      /** true = the result is NOT known (timeout, 5xx, lost response). Never retried; resolved by status query, webhook or the owner. */
      unknown?: boolean };
export type RefundRequest = { refundId: string; providerRef: string; amountMinor: number; currency: string };
export type RefundResult = { ok: true; providerRef: string } | { ok: false; message: string };

/** Collects money: a hosted page that saves a card (token), charges against the token, refunds. */
export interface PaymentProvider {
  readonly name: "simulated" | "morning";
  /** URL of the provider's hosted page where the store saves a card; it returns to `returnUrl` with a token. */
  createSetupSession(input: { storeOrgId: string; returnUrl: string }): Promise<{ url: string }>;
  charge(req: ChargeRequest): Promise<ChargeResult>;
  refund(req: RefundRequest): Promise<RefundResult>;
  /** Before charging again after an earlier attempt, look for a charge of this payment request that already went
   *  through (e.g. the response was lost). Prevents a double charge. Optional. */
  findCharge?(invoiceId: string): Promise<{ providerRef: string; document?: IssuedDocument } | null>;
  /** Verifies a webhook's signature and normalises it. Returns null when the signature is not valid. */
  parseWebhook(headers: Headers, rawBody: string): Promise<{ eventId: string; kind: string; payload: Record<string, unknown>;
    /** When the event says how a Duosell payment request's charge ended. */
    apply?: { invoiceId: string; outcome: "succeeded" | "failed"; providerRef: string | null } } | null>;
}

export type IssuedDocument = { docType: "tax_invoice_receipt" | "credit_note"; number: string; issuedOn: string; amountMinor: number; vatMinor: number;
  providerDocId?: string; url?: string };

/** Issues the official tax documents (tax invoice-receipt on payment, credit note on refund) with allocation numbers. */
export interface DocumentProvider {
  readonly name: "simulated" | "morning";
  issueInvoiceReceipt(input: { invoiceId: string; storeOrgId: string; feeMinor: number; vatMinor: number; totalMinor: number;
    offsetMinor: number; currency: string; paymentRef: string }): Promise<IssuedDocument>;
  issueCreditNote(input: { invoiceId: string; storeOrgId: string; amountMinor: number; currency: string; reason: string }): Promise<IssuedDocument>;
}

/** The runner reaches the database only through these named RPCs (service role). */
export type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;
