const TRACKING_NUMBER_PLACEHOLDER = "{tracking_number}";

/**
 * Tracking link for the customer, built from a template such as
 * "https://track.example/{tracking_number}". undefined when there is no usable template.
 */
export function trackingUrl(trackingNumber: string, template: string | undefined): string | undefined {
  if (!template?.includes(TRACKING_NUMBER_PLACEHOLDER)) return undefined;

  return template.replace(TRACKING_NUMBER_PLACEHOLDER, encodeURIComponent(trackingNumber));
}
