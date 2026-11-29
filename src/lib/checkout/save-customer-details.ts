import { MOBILE_CUSTOMER_NAME_PLACEHOLDER } from "@/lib/customer-auth-core";

type CheckoutCustomerDetails = {
  name: string;
  phone: string;
  address: string;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
};

type CheckoutTransaction = {
  customer: {
    updateMany(args: { where: { id: string; name: string }; data: { name: string } }): Promise<{ count: number }>;
  };
  customerAddress: {
    findFirst(args: { where: CheckoutCustomerDetails & { customerId: string } }): Promise<{ id: string } | null>;
    update(args: { where: { id: string }; data: Omit<CheckoutCustomerDetails, "phone"> & { phone: string; landmark: string | null } }): Promise<unknown>;
    create(args: { data: Omit<CheckoutCustomerDetails, "phone"> & { customerId: string; phone: string; landmark: string | null; isDefault: boolean } }): Promise<unknown>;
    count(args: { where: { customerId: string } }): Promise<number>;
  };
};

export async function saveCheckoutCustomerDetails(
  tx: CheckoutTransaction,
  customerId: string,
  details: CheckoutCustomerDetails,
) {
  await tx.customer.updateMany({
    where: { id: customerId, name: MOBILE_CUSTOMER_NAME_PLACEHOLDER },
    data: { name: details.name },
  });

  const addressData = {
    name: details.name,
    phone: details.phone,
    address: details.address,
    landmark: details.landmark || null,
    city: details.city,
    state: details.state,
    pincode: details.pincode,
  };
  const existing = await tx.customerAddress.findFirst({ where: { customerId, ...addressData } });
  if (existing) {
    await tx.customerAddress.update({ where: { id: existing.id }, data: addressData });
  } else {
    const count = await tx.customerAddress.count({ where: { customerId } });
    await tx.customerAddress.create({ data: { customerId, ...addressData, isDefault: count === 0 } });
  }
}
