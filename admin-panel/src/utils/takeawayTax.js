export const GST_MODES = {
  NONE: 'NONE',
  CGST_SGST: 'CGST_SGST',
  IGST: 'IGST',
};

export function toPaise(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

export function fromPaise(paise) {
  const p = Number(paise || 0);
  if (!Number.isFinite(p)) return 0;
  return Math.round(p) / 100;
}

function roundCurrency(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function clampRate(val, max = 100) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundCurrency(Math.min(max, Math.max(0, n)));
}

export function formatProductCode(product) {
  if (!product) return '—';
  if (product.productNumberCode && String(product.productNumberCode).trim()) {
    return String(product.productNumberCode).trim();
  }
  const n = Number(product.productNumber);
  if (Number.isInteger(n) && n > 0) {
    return String(n).padStart(3, '0');
  }
  return product.productId ? String(product.productId) : '—';
}

export function normalizeTaxSettings(settings = {}) {
  const gstEnabled = Boolean(settings?.gstEnabled);
  const rawMode = String(settings?.gstMode || 'NONE').toUpperCase();
  const gstin = String(settings?.gstin || '').trim();

  if (!gstEnabled || rawMode === GST_MODES.NONE) {
    return {
      gstEnabled: false,
      gstMode: GST_MODES.NONE,
      gstRatePercent: 0,
      cgstRatePercent: 0,
      sgstRatePercent: 0,
      igstRatePercent: 0,
      gstin,
    };
  }

  if (rawMode === GST_MODES.IGST) {
    const igst = clampRate(
      Number(settings?.igstRatePercent) > 0
        ? settings.igstRatePercent
        : settings?.gstRatePercent,
      100
    );
    return {
      gstEnabled: igst > 0,
      gstMode: igst > 0 ? GST_MODES.IGST : GST_MODES.NONE,
      gstRatePercent: igst,
      cgstRatePercent: 0,
      sgstRatePercent: 0,
      igstRatePercent: igst,
      gstin,
    };
  }

  const rawTotal = clampRate(settings?.gstRatePercent, 100);
  let cgst = clampRate(settings?.cgstRatePercent, 50);
  let sgst = clampRate(settings?.sgstRatePercent, 50);

  if (cgst === 0 && sgst === 0 && rawTotal > 0) {
    cgst = roundCurrency(rawTotal / 2);
    sgst = roundCurrency(rawTotal - cgst);
  }
  const effectiveTotal = roundCurrency(cgst + sgst);

  return {
    gstEnabled: effectiveTotal > 0,
    gstMode: effectiveTotal > 0 ? GST_MODES.CGST_SGST : GST_MODES.NONE,
    gstRatePercent: effectiveTotal,
    cgstRatePercent: cgst,
    sgstRatePercent: sgst,
    igstRatePercent: 0,
    gstin,
  };
}

export function calculateOrderTaxBreakdown({ subtotalAmount = 0, settings = {} } = {}) {
  const subtotalPaise = Math.max(0, toPaise(subtotalAmount));
  const taxCfg = normalizeTaxSettings(settings);

  if (!taxCfg.gstEnabled || subtotalPaise <= 0) {
    return {
      subtotalAmount: fromPaise(subtotalPaise),
      taxAmount: 0,
      grandTotalAmount: fromPaise(subtotalPaise),
      taxBreakdown: {
        ...taxCfg,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        totalTaxAmount: 0,
      },
    };
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (taxCfg.gstMode === GST_MODES.CGST_SGST) {
    cgstPaise = Math.round((subtotalPaise * taxCfg.cgstRatePercent) / 100);
    sgstPaise = Math.round((subtotalPaise * taxCfg.sgstRatePercent) / 100);
  } else if (taxCfg.gstMode === GST_MODES.IGST) {
    igstPaise = Math.round((subtotalPaise * taxCfg.igstRatePercent) / 100);
  }

  const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
  const grandTotalPaise = subtotalPaise + totalTaxPaise;

  return {
    subtotalAmount: fromPaise(subtotalPaise),
    taxAmount: fromPaise(totalTaxPaise),
    grandTotalAmount: fromPaise(grandTotalPaise),
    taxBreakdown: {
      ...taxCfg,
      cgstAmount: fromPaise(cgstPaise),
      sgstAmount: fromPaise(sgstPaise),
      igstAmount: fromPaise(igstPaise),
      totalTaxAmount: fromPaise(totalTaxPaise),
    },
  };
}
