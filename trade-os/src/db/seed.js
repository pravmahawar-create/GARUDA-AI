import { db } from './db.js'
import { DEFAULT_INDUSTRY_PACK_ID, getIndustryPack } from '../config/industryPacks.js'

export const PRODUCT_CATEGORIES = [
  'Cement',
  'Sariya - ISI (Raipur)',
  'Sariya - Branded',
  'Structural Steel',
  'Other'
]

const STARTER_CATALOG_BY_PACK = {
  building_materials: [
    { category: 'Cement', brand: 'UltraTech', variant: 'OPC 53 Grade', hsn: '25232910', unit: 'bag', gstRate: 28, stockUnit: 'bag' },
    { category: 'Cement', brand: 'UltraTech', variant: 'PPC', hsn: '25232930', unit: 'bag', gstRate: 28, stockUnit: 'bag' },
    { category: 'Cement', brand: 'ACC', variant: 'PPC Gold', hsn: '25232930', unit: 'bag', gstRate: 28, stockUnit: 'bag' },
    { category: 'Cement', brand: 'Ambuja', variant: 'PPC', hsn: '25232930', unit: 'bag', gstRate: 28, stockUnit: 'bag' },
    { category: 'Sariya - ISI (Raipur)', brand: 'ISI TMT', variant: '8mm TMT', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - ISI (Raipur)', brand: 'ISI TMT', variant: '10mm TMT', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - ISI (Raipur)', brand: 'ISI TMT', variant: '12mm TMT', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - ISI (Raipur)', brand: 'ISI TMT', variant: '16mm TMT', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - Branded', brand: 'Fortune', variant: '12mm Fe-550D', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - Branded', brand: 'Shoorveer', variant: '12mm TMT', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - Branded', brand: 'Kamdhenu', variant: '12mm Nxt', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Sariya - Branded', brand: 'Tata Tiscon', variant: '12mm 550SD', hsn: '72142090', unit: 'MT', gstRate: 18, stockUnit: 'kg' },
    { category: 'Structural Steel', brand: 'MS Angle', variant: '50x50x5mm', hsn: '72162100', unit: 'kg', gstRate: 18, stockUnit: 'kg' },
    { category: 'Structural Steel', brand: 'MS Channel', variant: '100x50mm', hsn: '72163100', unit: 'kg', gstRate: 18, stockUnit: 'kg' },
    { category: 'Other', brand: 'Binding Wire', variant: 'GI / MS', hsn: '72171010', unit: 'kg', gstRate: 18, stockUnit: 'kg' }
  ],
  fmcg_kirana: [
    { category: 'Grains & Pulses', brand: 'Basmati Rice', variant: '25kg Bag', hsn: '10063020', unit: 'bag', gstRate: 5, stockUnit: 'bag' },
    { category: 'Grains & Pulses', brand: 'Toor Dal', variant: '30kg Bag', hsn: '07136000', unit: 'bag', gstRate: 5, stockUnit: 'bag' },
    { category: 'Edible Oil & Ghee', brand: 'Refined Oil', variant: '1L Pouch Box', hsn: '15121910', unit: 'box', gstRate: 5, stockUnit: 'box' },
    { category: 'Packaged Food', brand: 'Wheat Flour', variant: '10kg Pack', hsn: '11010000', unit: 'pack', gstRate: 5, stockUnit: 'pack' },
    { category: 'Beverages', brand: 'Tea Pack', variant: '250g Carton', hsn: '09023020', unit: 'carton', gstRate: 5, stockUnit: 'carton' }
  ],
  hardware_electrical: [
    { category: 'Wires & Cables', brand: 'FR Copper Wire', variant: '1.5 sqmm Coil', hsn: '85444999', unit: 'coil', gstRate: 18, stockUnit: 'coil' },
    { category: 'Wires & Cables', brand: 'FR Copper Wire', variant: '2.5 sqmm Coil', hsn: '85444999', unit: 'coil', gstRate: 18, stockUnit: 'coil' },
    { category: 'Switches & Lights', brand: 'LED Panel', variant: '15W Round', hsn: '94054090', unit: 'nos', gstRate: 18, stockUnit: 'nos' },
    { category: 'Pipes & Fittings', brand: 'CPVC Pipe', variant: '1 inch 3m', hsn: '39172390', unit: 'pcs', gstRate: 18, stockUnit: 'pcs' },
    { category: 'Tools & Fasteners', brand: 'Wall Anchor', variant: 'Box of 100', hsn: '73181500', unit: 'box', gstRate: 18, stockUnit: 'box' }
  ],
  textiles_garments: [
    { category: 'Fabrics', brand: 'Cotton Shirting', variant: '60x60 Plain', hsn: '52081100', unit: 'meter', gstRate: 5, stockUnit: 'meter' },
    { category: 'Sarees & Ethnic', brand: 'Printed Saree', variant: 'Lot Mix', hsn: '54075290', unit: 'pcs', gstRate: 5, stockUnit: 'pcs' },
    { category: 'Readymade Men', brand: 'Cotton Shirt', variant: 'S/M/L/XL Set', hsn: '62052000', unit: 'set', gstRate: 5, stockUnit: 'set' },
    { category: 'Readymade Women', brand: 'Kurti Pack', variant: 'Assorted Bundle', hsn: '62044200', unit: 'bundle', gstRate: 5, stockUnit: 'bundle' }
  ],
  general_trading: [
    { category: 'Products', brand: 'Standard Item', variant: 'Default', hsn: '998319', unit: 'pcs', gstRate: 18, stockUnit: 'pcs' },
    { category: 'Wholesale Goods', brand: 'Bulk Pack', variant: 'Standard Box', hsn: '998319', unit: 'box', gstRate: 18, stockUnit: 'box' },
    { category: 'Services', brand: 'Consultation', variant: 'Service Charge', hsn: '998319', unit: 'service', gstRate: 18, stockUnit: 'service' }
  ]
}

/**
 * Pure starter catalog generator for a newly onboarded company.
 * Zero private company details, zero fake rates, zero fake stock.
 */
export function buildStarterProducts(companyId, industryPackId = DEFAULT_INDUSTRY_PACK_ID) {
  const pack = getIndustryPack(industryPackId)
  const rows = STARTER_CATALOG_BY_PACK[pack.id] || STARTER_CATALOG_BY_PACK.general_trading
  const now = new Date().toISOString()
  return rows.map((r, i) => ({
    id: `prod_${companyId}_${String(i + 1).padStart(3, '0')}`,
    companyId,
    category: r.category,
    brand: r.brand,
    variant: r.variant,
    hsn: r.hsn || pack.defaultHsn,
    unit: r.unit || pack.defaultUnit,
    gstRate: typeof r.gstRate === 'number' ? r.gstRate : pack.defaultGstRate,
    purchaseRate: 0,
    saleRate: 0,
    stockQty: 0,
    stockUnit: r.stockUnit || r.unit || pack.defaultUnit,
    updatedAt: now
  }))
}

/**
 * Clean first-boot invariant:
 * - Never auto-seed any private/hardcoded company details.
 * - Preserve all already-existing local Dexie records untouched on upgrades.
 * - When db.companies is empty, the UI shows the First-Boot Onboarding screen.
 */
export async function seedIfEmpty() {
  const companyCount = await db.companies.count()
  if (companyCount === 0) {
    return { needsOnboarding: true }
  }
  return { needsOnboarding: false }
}
