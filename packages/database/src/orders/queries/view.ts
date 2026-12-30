import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../../index.js';
import { getOrderPaymentSummary, type PaymentMethodCode } from '../../payments.js';
import { checkoutRow } from '../checkout.js';
import { formatWarehouseLocationAddress } from '../manual-queries.js';
import { OrderDomainError, type OrderView } from '../types.js';

export async function orderView(db: Kysely<DatabaseSchema>, orderId: string): Promise<OrderView> {
  const order = await sql<{
    id: string;
    organization_id: string;
    order_number: string;
    display_reference: string | null;
    order_status: OrderView['status'];
    source: OrderView['source'];
    sales_channel: OrderView['salesChannel'];
    delivery_method_code: OrderView['deliveryMethod'];
    pickup_location_id: string | null;
    pickup_location_code: string | null;
    pickup_location_name: string | null;
    pickup_location_address_json: unknown;
    pickup_address_override: string | null;
    pickup_instructions: string | null;
    pickup_recipient_name: string | null;
    pickup_recipient_phone: string | null;
    currency_code: string;
    payment_method: PaymentMethodCode;
    subtotal_amount: string;
    discount_amount: string;
    merchandise_net: string;
    total_amount: string;
    delivery_amount: string;
    tax_amount: string;
    rounding_adjustment: string;
    payment_fee_amount: string;
    version: string;
    created_at: Date;
    display_name: string;
    customer_id: string | null;
    phone: string;
    email: string | null;
    recipient_name: string | null;
    delivery_phone: string | null;
    address_line_1: string | null;
    address_line_2: string | null;
    geography_node_id: string | null;
    area: string | null;
    city: string | null;
    district: string | null;
    postal_code: string | null;
    country_code: string | null;
    is_gift: boolean;
    gift_message: string | null;
    hide_prices_on_parcel: boolean;
  }>`
    select order_row.id, order_row.organization_id, order_row.order_number, order_row.display_reference, order_row.order_status,
      order_row.source, order_row.sales_channel, order_row.delivery_method_code,
      order_row.pickup_location_id::text, pickup_loc.code as pickup_location_code, pickup_loc.name as pickup_location_name,
      pickup_loc.address_json as pickup_location_address_json,
      order_row.pickup_address_override, order_row.pickup_instructions,
      order_row.pickup_recipient_name, order_row.pickup_recipient_phone,
      order_row.currency_code, order_row.payment_method, order_row.version::text,
      order_row.subtotal_amount::text, order_row.discount_amount::text, order_row.delivery_amount::text,
      (order_row.subtotal_amount - order_row.discount_amount)::text as merchandise_net,
      order_row.tax_amount::text, order_row.rounding_adjustment::text, order_row.payment_fee_amount::text, order_row.total_amount::text, order_row.created_at,
      order_row.is_gift, order_row.gift_message, order_row.hide_prices_on_parcel,
      customer.customer_id::text as customer_id, customer.display_name, customer.phone, customer.email, address.recipient_name, address.phone as delivery_phone, address.address_line_1, address.address_line_2,
      address.geography_node_id, address.area, address.city, address.district, address.postal_code, address.country_code
    from orders.orders order_row
    join orders.order_customer_snapshots customer on customer.order_id = order_row.id
    left join orders.order_addresses address on address.order_id = order_row.id and address.address_type = 'DELIVERY'
    left join warehouse.locations pickup_loc on pickup_loc.id = order_row.pickup_location_id and pickup_loc.organization_id = order_row.organization_id
    where order_row.id = ${orderId}
  `.execute(db);
  const row = order.rows[0];
  if (!row) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
  const billingRow = (
    await sql<{
      recipient_name: string;
      phone: string;
      address_line_1: string;
      address_line_2: string | null;
      geography_node_id: string | null;
      area: string | null;
      city: string | null;
      district: string | null;
      postal_code: string | null;
      country_code: string;
    }>`select recipient_name, phone, address_line_1, address_line_2, geography_node_id, area, city, district, postal_code, country_code
      from orders.order_addresses
      where organization_id = ${row.organization_id} and order_id = ${orderId} and address_type = 'BILLING'
      limit 1`.execute(db)
  ).rows[0];
  const lines = await sql<{
    id: string;
    variant_id: string | null;
    sku_snapshot: string;
    product_title_snapshot: string;
    variant_title_snapshot: string | null;
    image_url_snapshot: string | null;
    quantity: string;
    unit_price: string;
    price_source: 'CATALOG' | 'MANUAL_OVERRIDE';
    price_override_reason: string | null;
    gross_amount: string;
    discount_amount: string;
    net_amount: string;
    line_status: 'ACTIVE' | 'CANCELLED';
    cancellation_reason_code: string | null;
    cancellation_reason_text: string | null;
    cancelled_at: Date | null;
    fulfilled_quantity: string;
    option_snapshot: readonly { name: string; value: string }[];
  }>`
    select ol.id, ol.variant_id, ol.sku_snapshot, ol.product_title_snapshot, ol.variant_title_snapshot, ol.image_url_snapshot,
      ol.quantity::text, ol.unit_price::text, ol.price_source, ol.price_override_reason, ol.gross_amount::text, ol.discount_amount::text, ol.net_amount::text,
      ol.line_status, ol.cancellation_reason_code, ol.cancellation_reason_text, ol.cancelled_at, ol.option_snapshot,
      coalesce(
        (select sum(fl.quantity)::text
         from fulfillment.fulfillment_lines fl
         join fulfillment.fulfillments f on f.id = fl.fulfillment_id
         where fl.order_line_id = ol.id and f.status <> 'CANCELLED'),
        '0'
      ) as fulfilled_quantity
    from orders.order_lines ol where ol.order_id = ${orderId} order by ol.id
  `.execute(db);
  const payment = await getOrderPaymentSummary(db, {
    organizationId: row.organization_id,
    orderId,
    paymentMethod: row.payment_method,
    expectedAmount: row.total_amount,
  });
  return {
    id: row.id,
    version: Number(row.version),
    orderNumber: row.order_number,
    displayReference: row.display_reference,
    status: row.order_status,
    source: row.source,
    salesChannel: row.sales_channel,
    deliveryMethod: row.delivery_method_code,
    pickup:
      row.delivery_method_code === 'CUSTOMER_PICKUP' && row.pickup_location_id
        ? (() => {
            const warehouseAddress = formatWarehouseLocationAddress(
              row.pickup_location_address_json,
            );
            return {
              locationId: row.pickup_location_id,
              locationCode: row.pickup_location_code ?? '',
              locationName: row.pickup_location_name ?? 'Pickup Location',
              warehouseAddress,
              addressOverride: row.pickup_address_override,
              effectiveAddress: row.pickup_address_override ?? warehouseAddress,
              instructions: row.pickup_instructions,
              recipientName: row.pickup_recipient_name,
              recipientPhone: row.pickup_recipient_phone,
            };
          })()
        : null,
    currency: row.currency_code,
    total: row.total_amount,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    customerName: row.display_name,
    customerPhone: row.phone,
    customerEmail: row.email,
    customerId: row.customer_id ?? null,
    paymentMethod: row.payment_method,
    paymentStatus: payment.status,
    payment,
    merchandiseGross: row.subtotal_amount,
    discountTotal: row.discount_amount,
    merchandiseNet: row.merchandise_net,
    deliveryAmount: row.delivery_amount,
    taxAmount: row.tax_amount,
    roundingAdjustment: row.rounding_adjustment,
    paymentFees: row.payment_fee_amount,
    customer: { displayName: row.display_name, phone: row.phone, email: row.email },
    address:
      row.recipient_name && row.delivery_phone && row.address_line_1 && row.country_code
        ? {
            recipientName: row.recipient_name,
            phone: row.delivery_phone,
            addressLine1: row.address_line_1,
            ...(row.address_line_2 ? { addressLine2: row.address_line_2 } : {}),
            ...(row.geography_node_id ? { geographyNodeId: row.geography_node_id } : {}),
            ...(row.area ? { area: row.area } : {}),
            ...(row.city ? { city: row.city } : {}),
            ...(row.district ? { district: row.district } : {}),
            ...(row.postal_code ? { postalCode: row.postal_code } : {}),
            countryCode: row.country_code,
          }
        : null,
    billingAddress: billingRow
      ? {
          recipientName: billingRow.recipient_name,
          phone: billingRow.phone,
          addressLine1: billingRow.address_line_1,
          ...(billingRow.address_line_2 ? { addressLine2: billingRow.address_line_2 } : {}),
          ...(billingRow.geography_node_id
            ? { geographyNodeId: billingRow.geography_node_id }
            : {}),
          ...(billingRow.area ? { area: billingRow.area } : {}),
          ...(billingRow.city ? { city: billingRow.city } : {}),
          ...(billingRow.district ? { district: billingRow.district } : {}),
          ...(billingRow.postal_code ? { postalCode: billingRow.postal_code } : {}),
          countryCode: billingRow.country_code,
        }
      : null,
    isGift: row.is_gift === true,
    giftMessage: row.gift_message ?? null,
    hidePricesOnParcel: row.hide_prices_on_parcel === true,
    lines: lines.rows.map((line) => {
      const fulfilled = line.fulfilled_quantity ?? '0';
      const remaining =
        line.line_status === 'CANCELLED'
          ? '0'
          : Math.max(0, Number(line.quantity) - Number(fulfilled)).toString();
      return {
        id: line.id,
        variantId: line.variant_id,
        sku: line.sku_snapshot,
        productTitle: line.product_title_snapshot,
        variantTitle: line.variant_title_snapshot,
        imageUrl: line.image_url_snapshot ?? null,
        quantity: line.quantity,
        unitPrice: line.unit_price,
        gross: line.gross_amount,
        discount: line.discount_amount,
        net: line.net_amount,
        status: line.line_status,
        cancellationReasonCode: line.cancellation_reason_code,
        cancellationReasonText: line.cancellation_reason_text,
        cancelledAt: line.cancelled_at?.toISOString() ?? null,
        fulfilledQuantity: fulfilled,
        remainingFulfillableQuantity: remaining,
        priceSource: line.price_source,
        priceOverrideReason: line.price_override_reason,
        options: line.option_snapshot,
      };
    }),
  };
}

export async function getOrderForCheckout(
  db: Kysely<DatabaseSchema>,
  checkoutToken: string,
): Promise<OrderView> {
  const checkout = await checkoutRow(db, checkoutToken);
  if (!checkout.resulting_order_id || checkout.status !== 'ORDER_PLACED')
    throw new OrderDomainError('NOT_FOUND', 'Order confirmation was not found.');
  return orderView(db, checkout.resulting_order_id);
}

export async function getOrderForCheckoutContext(
  db: Kysely<DatabaseSchema>,
  checkoutToken: string,
): Promise<{ order: OrderView; organizationId: string }> {
  const checkout = await checkoutRow(db, checkoutToken);
  if (!checkout.resulting_order_id || checkout.status !== 'ORDER_PLACED')
    throw new OrderDomainError('NOT_FOUND', 'Order confirmation was not found.');
  return {
    order: await orderView(db, checkout.resulting_order_id),
    organizationId: checkout.organization_id,
  };
}
