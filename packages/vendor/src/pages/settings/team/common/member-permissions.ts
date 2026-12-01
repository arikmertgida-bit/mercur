import { createRoleGrants } from "@mercurjs/dashboard-shared";
import { SellerRole } from "@mercurjs/types/seller";

/** The shared permission table rules, for a store's own roles. */
export const memberGrants = createRoleGrants(SellerRole.SELLER_ADMINISTRATION);

export const { effectiveGrant, grantsSomething, permissionsPayload, templateFor } = memberGrants;
