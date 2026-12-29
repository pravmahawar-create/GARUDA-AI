// Multi-Industry Business Packs for GARUDA TradeOS
// Enables one app binary to serve any Indian business house (building materials,
// FMCG/kirana, hardware/electrical, textiles/garments, general trading/services)
// with per-firm isolation and zero hardcoded private company details.

export const DEFAULT_INDUSTRY_PACK_ID = 'building_materials'

export const INDUSTRY_PACKS = {
  building_materials: {
    id: 'building_materials',
    name: 'Building Materials',
    shortName: 'Cement & Loha',
    tagline: 'Cement, Sariya, Steel, Sand & Aggregates',
    units: ['MT', 'kg', 'bag', 'quintal', 'pcs', 'truck'],
    defaultUnit: 'MT',
    defaultGstRate: 18,
    gstPresets: [
      { rate: 0, label: '0%' },
      { rate: 5, label: '5%' },
      { rate: 12, label: '12%' },
      { rate: 18, label: '18% Steel' },
      { rate: 28, label: '28% Cement' }
    ],
    categories: [
      'Cement',
      'Sariya - ISI (Raipur)',
      'Sariya - Branded',
      'Structural Steel',
      'Other'
    ],
    defaultCategory: 'Sariya - ISI (Raipur)',
    defaultHsn: '72142090',
    labels: {
      navHome: 'Home',
      navBill: 'Bill',
      navMaal: 'Maal',
      navKhata: 'Khata',
      newBill: 'Naya Bill',
      photoCount: 'Photo Count',
      inward: 'Gaadi Aayi',
      agents: 'Labour & Comm.',
      siteLabel: 'Delivery Site',
      vehicleLabel: 'Vehicle / Truck No.',
      inwardSubtab: 'Gaadi Aayi'
    },
    extraFields: [
      { key: 'brand', label: 'Brand / Mill', placeholder: 'e.g. UltraTech, Kamdhenu' },
      { key: 'variant', label: 'Size / Grade', placeholder: 'e.g. 12mm TMT, PPC' }
    ],
    aiPromptHint: 'Building Materials trading (Cement, Sariya/TMT Steel, Structural Steel). Default GST: Steel/Sariya 18% (HSN 72142090), Cement 28% (HSN 25232930). Primary units: MT, kg, bag, quintal, truck.'
  },

  fmcg_kirana: {
    id: 'fmcg_kirana',
    name: 'FMCG & Kirana Wholesale',
    shortName: 'Kirana / FMCG',
    tagline: 'Grocery, Packaged Goods, Beverages & Daily Essentials',
    units: ['pcs', 'carton', 'box', 'pack', 'kg', 'litre', 'bag'],
    defaultUnit: 'carton',
    defaultGstRate: 12,
    gstPresets: [
      { rate: 0, label: '0% Essential' },
      { rate: 5, label: '5% Food' },
      { rate: 12, label: '12% Pack' },
      { rate: 18, label: '18% FMCG' },
      { rate: 28, label: '28%' }
    ],
    categories: [
      'Grains & Pulses',
      'Edible Oil & Ghee',
      'Packaged Food',
      'Beverages',
      'Personal Care',
      'Other'
    ],
    defaultCategory: 'Packaged Food',
    defaultHsn: '21069099',
    labels: {
      navHome: 'Home',
      navBill: 'Bill',
      navMaal: 'Stock',
      navKhata: 'Khata',
      newBill: 'Naya Bill',
      photoCount: 'Carton Count',
      inward: 'Stock Aaya',
      agents: 'Staff & Comm.',
      siteLabel: 'Delivery Area / Route',
      vehicleLabel: 'Tempo / Van No.',
      inwardSubtab: 'Stock Aaya'
    },
    extraFields: [
      { key: 'mrp', label: 'MRP', placeholder: 'e.g. ₹120' },
      { key: 'batchExpiry', label: 'Batch / Expiry', placeholder: 'e.g. B24 / Dec-27' }
    ],
    aiPromptHint: 'FMCG & Kirana Wholesale business. Typical items: grains, edible oil, packaged food, beverages, daily essentials. Default GST: 0%/5%/12%/18% based on item. Primary units: pcs, carton, box, pack, kg, litre.'
  },

  hardware_electrical: {
    id: 'hardware_electrical',
    name: 'Hardware, Electrical & Sanitary',
    shortName: 'Hardware',
    tagline: 'Wires, Pipes, Switches, Fittings, Tools & Sanitaryware',
    units: ['nos', 'pcs', 'meter', 'coil', 'box', 'set', 'kg'],
    defaultUnit: 'nos',
    defaultGstRate: 18,
    gstPresets: [
      { rate: 5, label: '5%' },
      { rate: 12, label: '12%' },
      { rate: 18, label: '18% Std' },
      { rate: 28, label: '28% Luxury' }
    ],
    categories: [
      'Wires & Cables',
      'Switches & Lights',
      'Pipes & Fittings',
      'Sanitaryware',
      'Tools & Fasteners',
      'Other'
    ],
    defaultCategory: 'Wires & Cables',
    defaultHsn: '85444999',
    labels: {
      navHome: 'Home',
      navBill: 'Bill',
      navMaal: 'Inventory',
      navKhata: 'Khata',
      newBill: 'Naya Bill',
      photoCount: 'Box Count',
      inward: 'Stock Aaya',
      agents: 'Sales & Comm.',
      siteLabel: 'Project / Site',
      vehicleLabel: 'Delivery / LR No.',
      inwardSubtab: 'Stock Aaya'
    },
    extraFields: [
      { key: 'modelNo', label: 'Model / SKU', placeholder: 'e.g. 2.5sqmm FR' },
      { key: 'warranty', label: 'Warranty', placeholder: 'e.g. 2 Years' }
    ],
    aiPromptHint: 'Hardware, Electrical & Sanitary trading business. Typical items: wires, cables, switches, pipes, fittings, tools, sanitaryware. Default GST: 18%. Primary units: nos, pcs, meter, coil, box, set.'
  },

  textiles_garments: {
    id: 'textiles_garments',
    name: 'Textiles & Garments',
    shortName: 'Textiles',
    tagline: 'Fabrics, Sarees, Readymade Garments & Wholesale Lots',
    units: ['meter', 'pcs', 'set', 'dozen', 'bundle', 'box'],
    defaultUnit: 'pcs',
    defaultGstRate: 5,
    gstPresets: [
      { rate: 0, label: '0%' },
      { rate: 5, label: '5% Apparel' },
      { rate: 12, label: '12% Garment' },
      { rate: 18, label: '18%' }
    ],
    categories: [
      'Fabrics',
      'Sarees & Ethnic',
      'Readymade Men',
      'Readymade Women',
      'Kids Wear',
      'Other'
    ],
    defaultCategory: 'Fabrics',
    defaultHsn: '52081100',
    labels: {
      navHome: 'Home',
      navBill: 'Bill',
      navMaal: 'Catalog',
      navKhata: 'Khata',
      newBill: 'Naya Bill',
      photoCount: 'Lot Count',
      inward: 'Lot Aaya',
      agents: 'Brokers & Comm.',
      siteLabel: 'Dispatch City',
      vehicleLabel: 'Transport / Bilty No.',
      inwardSubtab: 'Lot Aaya'
    },
    extraFields: [
      { key: 'size', label: 'Size', placeholder: 'e.g. S/M/L/XL' },
      { key: 'colorDesign', label: 'Color / Design', placeholder: 'e.g. Navy / Print #12' }
    ],
    aiPromptHint: 'Textiles & Garments wholesale business. Typical items: fabrics, sarees, readymade apparel, lots. Default GST: 5% (<=₹1000 apparel) or 12%. Primary units: meter, pcs, set, dozen, bundle.'
  },

  general_trading: {
    id: 'general_trading',
    name: 'General Trading & Services',
    shortName: 'General',
    tagline: 'Flexible Setup for Any Wholesale, Retail or Service Business',
    units: ['pcs', 'nos', 'kg', 'box', 'set', 'hrs', 'day', 'service'],
    defaultUnit: 'pcs',
    defaultGstRate: 18,
    gstPresets: [
      { rate: 0, label: '0% Exempt' },
      { rate: 5, label: '5%' },
      { rate: 12, label: '12%' },
      { rate: 18, label: '18% Std' },
      { rate: 28, label: '28%' }
    ],
    categories: [
      'Products',
      'Wholesale Goods',
      'Services',
      'Packages',
      'Other'
    ],
    defaultCategory: 'Products',
    defaultHsn: '998319',
    labels: {
      navHome: 'Home',
      navBill: 'Bill',
      navMaal: 'Items',
      navKhata: 'Khata',
      newBill: 'Naya Bill',
      photoCount: 'Item Count',
      inward: 'Purchase In',
      agents: 'Team & Comm.',
      siteLabel: 'Location / Branch',
      vehicleLabel: 'Ref / Dispatch No.',
      inwardSubtab: 'Purchase In'
    },
    extraFields: [
      { key: 'spec', label: 'Specification', placeholder: 'e.g. Grade / Plan' },
      { key: 'sku', label: 'SKU / Code', placeholder: 'e.g. ITEM-001' }
    ],
    aiPromptHint: 'General Trading / Service business. Adapt units, HSN/SAC codes, and GST rates based on the actual item or service described. Never assume cement or steel unless explicitly stated.'
  }
}

export function getIndustryPackList() {
  return Object.values(INDUSTRY_PACKS)
}

export function getIndustryPack(idOrCompany) {
  const id = typeof idOrCompany === 'string'
    ? idOrCompany
    : idOrCompany?.industryPackId
  return INDUSTRY_PACKS[id] || INDUSTRY_PACKS[DEFAULT_INDUSTRY_PACK_ID]
}
