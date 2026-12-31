import * as sizingGuideSchemaRepair from './3232_sizing_guide_schema_repair.js';
import * as catalogMerchandising from './3229_catalog_merchandising.js';
import * as catalogCategoryPaths from './3228_catalog_category_paths.js';
import * as checkoutDeliveryAreas from './3227_checkout_delivery_areas.js';
import * as retailMoneySettlement from './3226_retail_money_settlement.js';
import * as privacyPreferences from './3225_privacy_preferences.js';
import * as commerceMeasurement from './3224_commerce_measurement.js';
import * as checkoutQuotes from './3221_checkout_quotes.js';
import * as checkoutDelivery from './3220_checkout_delivery.js';
import * as checkoutFoundation from './3219_checkout_foundation.js';
import * as cartObservations from './3218_cart_observations.js';
import * as cartAnalytics from './3217_cart_analytics.js';
import * as accountCart from './3216_account_cart.js';
import * as cartIntegrity from './3215_cart_integrity.js';
import * as cartCredentialRetirement from './3214_cart_credential_retirement.js';
import * as cartFoundation from './3213_cart_foundation.js';
import * as wishlistAnalytics from './3212_wishlist_analytics.js';
import type { Migration, MigrationProvider } from 'kysely/migration';

import * as baseline from './0000_extensions_and_database_baseline.js';
import * as platform from './0001_platform_core.js';
import * as audit from './0002_audit_foundation.js';
import * as operations from './0003_platform_operations.js';
import * as iam from './0004_iam_and_authentication.js';
import * as emailNormalization from './0005_iam_user_normalization.js';
import * as catalog from './0200_catalog.js';
import * as sizing from './0300_sizing.js';
import * as sizingCategoryDefaults from './0301_sizing_category_defaults.js';
import * as media from './0400_media.js';
import * as warehouse from './0500_warehouse.js';
import * as inventory from './0600_inventory.js';
import * as inventoryStocktakeTimestamp from './0601_inventory_stocktake_session_timestamp.js';
import * as geography from './0650_geography.js';
import * as customers from './0700_customers.js';
import * as pricing from './0800_pricing.js';
import * as promotions from './0900_promotions.js';
import * as cart from './1000_cart.js';
import * as geographySourceCodeNulls from './1001_geography_source_code_nulls.js';
import * as ordersCheckoutCod from './1100_orders_checkout_cod.js';
import * as payments from './1200_payments.js';
import * as checkoutPaymentDefault from './1201_checkout_payment_default.js';
import * as refundAllocations from './1202_refund_allocations.js';
import * as fulfillment from './1300_fulfillment.js';
import * as delivery from './1400_delivery.js';
import * as procurement from './1500_procurement.js';
import * as inboundShipment from './1600_inbound_shipment.js';
import * as receiving from './1700_receiving.js';
import * as landedCost from './1800_landed_cost.js';
import * as costing from './1900_costing.js';
import * as costingAdjustmentEffects from './1901_costing_adjustment_effects.js';
import * as returns from './2000_returns.js';
import * as returnCostRecovery from './2100_return_cost_recovery.js';
import * as returnCostLayerProvenance from './2101_return_cost_layer_provenance.js';
import * as finance from './2200_finance.js';
import * as reviews from './2300_reviews.js';
import * as notificationsIntegrations from './2400_notifications_integrations.js';
import * as notificationsIntegrationsOperations from './2601_notifications_integrations_operations.js';
import * as analytics from './2500_analytics.js';
import * as analyticsReportingOperations from './2602_analytics_reporting_operations.js';
import * as adminOperations from './2600_admin_operations.js';
import * as adminOperationsComplete from './2603_admin_operations_complete.js';
import * as storefrontSearch from './2700_storefront_search.js';
import * as operationalControls from './2701_operational_controls.js';
import * as supplyOperations from './2800_supply_operations.js';
import * as assetManagement from './2900_asset_management.js';
import * as centralizedRuntimeSettings from './3000_centralized_runtime_settings.js';
import * as unitTraceability from './3100_unit_traceability.js';
import * as messagingCore from './3200_messaging_core.js';
import * as messagingReconciliation from './3201_messaging_reconciliation.js';
import * as messagingPerformance from './3202_messaging_performance.js';
import * as mediaPurgeRecovery from './3203_media_purge_recovery.js';
import * as mediaPurgeReferenceIndexes from './3204_media_purge_reference_indexes.js';
import * as externalMediaImports from './3205_external_media_imports.js';
import * as mediaRenditionRepair from './3206_media_rendition_repair.js';
import * as productRecommendations from './3207_product_recommendations.js';
import * as wishlistSharing from './3208_wishlist_sharing.js';
import * as accountWishlist from './3209_account_wishlist.js';
import * as wishlistShareLifecycle from './3210_wishlist_share_lifecycle.js';
import * as wishlistShareReceiptTombstones from './3211_wishlist_share_receipt_tombstones.js';

/**
 * The migration list is deliberately explicit. Migration files are reviewed
 * source, not a runtime schema-push mechanism or Better Auth auto-migration.
 */
export const migrations = {
  '0000_extensions_and_database_baseline': baseline,
  '0001_platform_core': platform,
  '0002_audit_foundation': audit,
  '0003_platform_operations': operations,
  '0004_iam_and_authentication': iam,
  '0005_iam_user_normalization': emailNormalization,
  '0200_catalog': catalog,
  '0300_sizing': sizing,
  '0301_sizing_category_defaults': sizingCategoryDefaults,
  '0400_media': media,
  '0500_warehouse': warehouse,
  '0600_inventory': inventory,
  '0601_inventory_stocktake_session_timestamp': inventoryStocktakeTimestamp,
  '0650_geography': geography,
  '0700_customers': customers,
  '0800_pricing': pricing,
  '0900_promotions': promotions,
  '1000_cart': cart,
  '1001_geography_source_code_nulls': geographySourceCodeNulls,
  '1100_orders_checkout_cod': ordersCheckoutCod,
  '1200_payments': payments,
  '1201_checkout_payment_default': checkoutPaymentDefault,
  '1202_refund_allocations': refundAllocations,
  '1300_fulfillment': fulfillment,
  '1400_delivery': delivery,
  '1500_procurement': procurement,
  '1600_inbound_shipment': inboundShipment,
  '1700_receiving': receiving,
  '1800_landed_cost': landedCost,
  '1900_costing': costing,
  '1901_costing_adjustment_effects': costingAdjustmentEffects,
  '2000_returns': returns,
  '2100_return_cost_recovery': returnCostRecovery,
  '2101_return_cost_layer_provenance': returnCostLayerProvenance,
  '2200_finance': finance,
  '2300_reviews': reviews,
  '2400_notifications_integrations': notificationsIntegrations,
  '2601_notifications_integrations_operations': notificationsIntegrationsOperations,
  '2500_analytics': analytics,
  '2602_analytics_reporting_operations': analyticsReportingOperations,
  '2600_admin_operations': adminOperations,
  '2603_admin_operations_complete': adminOperationsComplete,
  '2700_storefront_search': storefrontSearch,
  '2701_operational_controls': operationalControls,
  '2800_supply_operations': supplyOperations,
  '2900_asset_management': assetManagement,
  '3000_centralized_runtime_settings': centralizedRuntimeSettings,
  '3100_unit_traceability': unitTraceability,
  '3200_messaging_core': messagingCore,
  '3201_messaging_reconciliation': messagingReconciliation,
  '3202_messaging_performance': messagingPerformance,
  '3203_media_purge_recovery': mediaPurgeRecovery,
  '3204_media_purge_reference_indexes': mediaPurgeReferenceIndexes,
  '3205_external_media_imports': externalMediaImports,
  '3206_media_rendition_repair': mediaRenditionRepair,
  '3207_product_recommendations': productRecommendations,
  '3208_wishlist_sharing': wishlistSharing,
  '3209_account_wishlist': accountWishlist,
  '3210_wishlist_share_lifecycle': wishlistShareLifecycle,
  '3211_wishlist_share_receipt_tombstones': wishlistShareReceiptTombstones,
  '3212_wishlist_analytics': wishlistAnalytics,
  '3213_cart_foundation': cartFoundation,
  '3214_cart_credential_retirement': cartCredentialRetirement,
  '3215_cart_integrity': cartIntegrity,
  '3216_account_cart': accountCart,
  '3217_cart_analytics': cartAnalytics,
  '3218_cart_observations': cartObservations,
  '3219_checkout_foundation': checkoutFoundation,
  '3220_checkout_delivery': checkoutDelivery,
  '3221_checkout_quotes': checkoutQuotes,
  '3222_manual_payment_integrity': manualPaymentIntegrity,
  '3223_checkout_placement': checkoutPlacement,
  '3224_commerce_measurement': commerceMeasurement,
  '3225_privacy_preferences': privacyPreferences,
  '3226_retail_money_settlement': retailMoneySettlement,
  '3227_checkout_delivery_areas': checkoutDeliveryAreas,
  '3228_catalog_category_paths': catalogCategoryPaths,
  '3229_catalog_merchandising': catalogMerchandising,
  '3230_pending_inventory_cost': pendingInventoryCost,
  '3231_pending_return_cost': pendingReturnCost,
  '3232_sizing_guide_schema_repair': sizingGuideSchemaRepair,
  '3233_existing_stock_valuation': existingStockValuation,
  '3234_existing_stock_valuation_correction': existingStockValuationCorrection,
  '3235_historical_stock_cost_review': historicalStockCostReview,
  '3236_exact_return_cost': exactReturnCost,
  '3237_finance_write_guards': financeWriteGuards,
  '3238_historical_cost_posting': historicalCostPosting,
  '3239_reviewed_cost_posting_authorization': reviewedCostPostingAuthorization,
  '3240_statement_date': statementDate,
  '3241_transfer_reversal': transferReversal,
  '3242_bank_statements': bankStatements,
  '3243_adjustment_reversal': adjustmentReversal,
  '3244_general_ledger': generalLedger,
  '3245_financial_evidence': financialEvidence,
  '3246_pending_finance_commands': pendingFinanceCommands,
  '3247_finance_recovery_review': financeRecoveryReview,
  '3248_storefront_announcements': storefrontAnnouncements,
  '3249_shopper_authentication': shopperAuthentication,
  '3250_shopper_profile_security': shopperProfileSecurity,
  '3251_shopper_support': shopperSupport,
  '3252_iam_email_policies': iamEmailPolicies,
  '3253_staff_verification_email': staffVerificationEmail,
  '3254_invitation_sender': invitationSender,
  '3255_email_template_versions': emailTemplateVersions,
  '3256_review_invitation_delivery': reviewInvitationDelivery,
  '3257_manual_mfs_accounts_and_solo_ops': manualMfsAccountsAndSoloOps,
  '3258_dynamic_checkout_payment_methods': dynamicCheckoutPaymentMethods,
  '3259_checkout_guest_email': checkoutGuestEmail,
  '3260_messaging_csat_and_nudges': messagingCsatAndNudges,
  '3261_chat_rate_limits': chatRateLimits,
  '3262_customer_chat_follow_ups': customerChatFollowUps,
  '3263_website_read_receipt_repair': websiteReadReceiptRepair,
  '3264_integrity_schedule_buckets': integrityScheduleBuckets,
  '3265_display_references': displayReferences,
  '3266_security_center': securityCenter,
  '3267_security_probe_policy': securityProbePolicy,
  '3268_seven_character_display_references': sevenCharacterDisplayReferences,
  '3269_shopper_auth_otp_security_and_funnel': shopperAuthOtpSecurityAndFunnel,
  '3270_contact_us_module': contactUsModule,
  '3271_contact_spam_cleanup_index': contactSpamCleanupIndex,
  '3272_checkout_gifting_and_billing': checkoutGiftingAndBilling,
  '3273_shopper_return_requests': shopperReturnRequests,
  '3274_sizing_v2_redesign': sizingV2Redesign,
  '3275_retire_legacy_sizing': retireLegacySizing,
  '3276_customer_pickup': customerPickup,
  '3277_customer_pickup_indexes': customerPickupIndexes,
  '3278_order_workspace_indexes': orderWorkspaceIndexes,
  '3279_order_list_indexes': orderListIndexes,
  '3280_meta_token_and_compliance': metaTokenAndCompliance,
  '3281_meta_policy_and_rate_limits': metaPolicyAndRateLimits,
  '3282_messaging_schema_and_indexes': messagingSchemaAndIndexes,
  '3283_meta_attachment_cache': metaAttachmentCache,
  '3284_meta_audit_hardening': metaAuditHardening,
  '3285_messaging_reporting_indexes': messagingReportingIndexes,
} satisfies Record<string, Migration>;

export const migrationProvider: MigrationProvider = {
  async getMigrations(): Promise<Record<string, Migration>> {
    return migrations;
  },
};
import * as manualPaymentIntegrity from './3222_manual_payment_integrity.js';
import * as checkoutPlacement from './3223_checkout_placement.js';
import * as pendingInventoryCost from './3230_pending_inventory_cost.js';
import * as pendingReturnCost from './3231_pending_return_cost.js';
import * as existingStockValuation from './3233_existing_stock_valuation.js';
import * as existingStockValuationCorrection from './3234_existing_stock_valuation_correction.js';
import * as historicalStockCostReview from './3235_historical_stock_cost_review.js';
import * as exactReturnCost from './3236_exact_return_cost.js';
import * as financeRecoveryReview from './3247_finance_recovery_review.js';
import * as storefrontAnnouncements from './3248_storefront_announcements.js';
import * as shopperAuthentication from './3249_shopper_authentication.js';
import * as shopperSupport from './3251_shopper_support.js';
import * as iamEmailPolicies from './3252_iam_email_policies.js';
import * as staffVerificationEmail from './3253_staff_verification_email.js';
import * as invitationSender from './3254_invitation_sender.js';
import * as emailTemplateVersions from './3255_email_template_versions.js';
import * as reviewInvitationDelivery from './3256_review_invitation_delivery.js';
import * as manualMfsAccountsAndSoloOps from './3257_manual_mfs_accounts_and_solo_ops.js';
import * as dynamicCheckoutPaymentMethods from './3258_dynamic_checkout_payment_methods.js';
import * as checkoutGuestEmail from './3259_checkout_guest_email.js';
import * as messagingCsatAndNudges from './3260_messaging_csat_and_nudges.js';
import * as chatRateLimits from './3261_chat_rate_limits.js';
import * as customerChatFollowUps from './3262_customer_chat_follow_ups.js';
import * as websiteReadReceiptRepair from './3263_website_read_receipt_repair.js';
import * as integrityScheduleBuckets from './3264_integrity_schedule_buckets.js';
import * as shopperProfileSecurity from './3250_shopper_profile_security.js';
import * as pendingFinanceCommands from './3246_pending_finance_commands.js';
import * as financialEvidence from './3245_financial_evidence.js';
import * as generalLedger from './3244_general_ledger.js';
import * as adjustmentReversal from './3243_adjustment_reversal.js';
import * as bankStatements from './3242_bank_statements.js';
import * as transferReversal from './3241_transfer_reversal.js';
import * as statementDate from './3240_statement_date.js';
import * as financeWriteGuards from './3237_finance_write_guards.js';
import * as historicalCostPosting from './3238_historical_cost_posting.js';
import * as reviewedCostPostingAuthorization from './3239_reviewed_cost_posting_authorization.js';

import * as displayReferences from './3265_display_references.js';
import * as securityCenter from './3266_security_center.js';
import * as securityProbePolicy from './3267_security_probe_policy.js';

import * as sevenCharacterDisplayReferences from './3268_seven_character_display_references.js';
import * as shopperAuthOtpSecurityAndFunnel from './3269_shopper_auth_otp_security_and_funnel.js';
import * as contactUsModule from './3270_contact_us_module.js';
import * as contactSpamCleanupIndex from './3271_contact_spam_cleanup_index.js';
import * as checkoutGiftingAndBilling from './3272_checkout_gifting_and_billing.js';
import * as shopperReturnRequests from './3273_shopper_return_requests.js';
import * as sizingV2Redesign from './3274_sizing_v2_redesign.js';
import * as retireLegacySizing from './3275_retire_legacy_sizing.js';
import * as customerPickup from './3276_customer_pickup.js';
import * as customerPickupIndexes from './3277_customer_pickup_indexes.js';
import * as orderWorkspaceIndexes from './3278_order_workspace_indexes.js';
import * as orderListIndexes from './3279_order_list_indexes.js';
import * as metaTokenAndCompliance from './3280_meta_token_and_compliance.js';
import * as metaPolicyAndRateLimits from './3281_meta_policy_and_rate_limits.js';
import * as messagingSchemaAndIndexes from './3282_messaging_schema_and_indexes.js';
import * as metaAttachmentCache from './3283_meta_attachment_cache.js';
import * as metaAuditHardening from './3284_meta_audit_hardening.js';
import * as messagingReportingIndexes from './3285_messaging_reporting_indexes.js';
