import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';

async function loadChallanImageForPdf(url: string): Promise<{ dataUrl: string; width: number; height: number; format: string } | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const isPng = blob.type.includes('png');
          resolve({
            dataUrl,
            width: img.naturalWidth || img.width || 800,
            height: img.naturalHeight || img.height || 600,
            format: isPng ? 'PNG' : 'JPEG',
          });
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    console.warn('Could not load challan image for PDF:', e);
    return null;
  }
}

export async function generateAndShareInvoice(invoice: any, party: any) {
  const doc = new jsPDF();
  
  // Header
  doc.setFontSize(20);
  doc.text('TAX INVOICE', 105, 20, { align: 'center' });

  // Company Info
  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 30);
  doc.text('123 Business Road, City', 14, 35);

  // Invoice Info
  doc.text(`Invoice No: ${invoice.invoice_number}`, 140, 30);
  doc.text(`Date: ${new Date(invoice.invoice_date).toLocaleDateString()}`, 140, 35);
  if (invoice.due_date) {
    doc.text(`Due Date: ${new Date(invoice.due_date).toLocaleDateString()}`, 140, 40);
  }

  // Party Info
  doc.text('Billed To:', 14, 50);
  doc.setFont('', 'bold');
  doc.text(party?.name || 'Unknown Party', 14, 55);
  doc.setFont('', 'normal');
  doc.text(`Agent: ${party?.agent_name || '-'}`, 14, 60);

  // Billing & Shipping Address
  doc.text('Billing Address:', 14, 70);
  const billLines = invoice.billing_address ? invoice.billing_address.split(',') : ['-'];
  doc.text(billLines, 14, 75);

  doc.text('Shipping Address:', 105, 70);
  const shipLines = invoice.shipping_address ? invoice.shipping_address.split(',') : ['-'];
  doc.text(shipLines, 105, 75);

  // Items Table
  const tableData = (invoice.items || []).map((item: any) => [
    item.item_name,
    item.meter,
    `Rs. ${item.rate}`,
    `Rs. ${item.total}`
  ]);

  autoTable(doc, {
    startY: 95,
    head: [['Item Name', 'Meter / Qty', 'Rate', 'Total Amount']],
    body: tableData,
    foot: [['', '', 'Grand Total:', `Rs. ${invoice.amount}`]],
    theme: 'grid',
    headStyles: { fillColor: [234, 179, 8] },
    footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0] },
  });

  // Append Delivery Challan page if attached
  if (invoice.delivery_challan_url && !invoice.delivery_challan_url.toLowerCase().split('?')[0].endsWith('.pdf')) {
    try {
      const challanImg = await loadChallanImageForPdf(invoice.delivery_challan_url);
      if (challanImg) {
        doc.addPage();

        doc.setFontSize(16);
        doc.setFont('', 'bold');
        doc.text('DELIVERY CHALLAN / ACKNOWLEDGEMENT', 105, 18, { align: 'center' });

        doc.setFontSize(10);
        doc.setFont('', 'normal');
        doc.text(`Invoice No: ${invoice.invoice_number}`, 14, 28);
        doc.text(`Party: ${party?.name || 'Customer'}`, 14, 34);
        doc.text(`Date: ${new Date(invoice.invoice_date).toLocaleDateString()}`, 140, 28);

        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.4);
        doc.line(14, 38, 196, 38);

        const maxWidth = 182;
        const maxHeight = 236;
        let imgWidth = maxWidth;
        let imgHeight = (challanImg.height * maxWidth) / challanImg.width;

        if (imgHeight > maxHeight) {
          imgHeight = maxHeight;
          imgWidth = (challanImg.width * maxHeight) / challanImg.height;
        }

        const posX = 14 + (maxWidth - imgWidth) / 2;
        const posY = 44;

        doc.addImage(challanImg.dataUrl, challanImg.format, posX, posY, imgWidth, imgHeight);
      }
    } catch (e) {
      console.error('Error adding challan image to PDF', e);
    }
  }

  // Export PDF
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];
  const fileName = `Invoice_${invoice.invoice_number}.pdf`;

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache
      });

      await Share.share({
        title: 'Invoice',
        text: `Here is your invoice ${invoice.invoice_number} from Maxwell Accounting.`,
        url: savedFile.uri,
        dialogTitle: 'Share Invoice'
      });
    } catch (err) {
      console.error('Error sharing PDF', err);
      alert('Error sharing PDF on device');
    }
  } else {
    // Web fallback: Open preview in new tab
    const blob = doc.output('blob');
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, `_blank_${Date.now()}`);
  }
}

// ── Party Statement PDF ───────────────────────────────────────────────────────

export async function generateAndSharePartyStatement(party: any, unpaidInvoices: any[], unallocatedBalance: number = 0, journalBalance: number = 0) {
  const doc = new jsPDF();
  const today = new Date().toLocaleDateString('en-IN');

  // Header
  doc.setFontSize(18);
  doc.text('OUTSTANDING STATEMENT', 105, 18, { align: 'center' });

  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 28);
  doc.text(`Date: ${today}`, 140, 28);

  // Party info
  doc.setDrawColor(108, 99, 255);
  doc.setLineWidth(0.5);
  doc.line(14, 34, 196, 34);

  doc.setFontSize(11);
  doc.setFont('', 'bold');
  doc.text(party.name || '', 14, 42);
  doc.setFont('', 'normal');
  doc.setFontSize(9);
  if (party.phone) doc.text(`Phone: ${party.phone}`, 14, 47);
  if (party.billing_city) doc.text(`City: ${party.billing_city}`, 14, 52);
  if (party.agent_name) doc.text(`Agent: ${party.agent_name}`, 14, 57);

  // Unpaid invoices table (old-to-new)
  const sortedInvoices = [...unpaidInvoices].sort(
    (a: any, b: any) =>
      new Date(a.invoice_date).getTime() - new Date(b.invoice_date).getTime() || Number(a.id) - Number(b.id)
  );
  const rows = sortedInvoices.map((inv: any) => {
    const billAmt = Number(inv.amount || 0);
    const pendingAmt = Number(inv.balance_due || 0);
    const recvdAmt = Math.max(0, billAmt - pendingAmt);
    return [
      inv.invoice_number,
      new Date(inv.invoice_date).toLocaleDateString('en-IN'),
      `Rs. ${billAmt.toFixed(2)}`,
      `Rs. ${recvdAmt.toFixed(2)}`,
      `Rs. ${pendingAmt.toFixed(2)}`,
    ];
  });

  const totalOutstanding = sortedInvoices.reduce((s: number, i: any) => s + Number(i.balance_due), 0);
  const netPayable = totalOutstanding - unallocatedBalance + journalBalance;

  let foot: any[] = [];
  
  if (unallocatedBalance > 0 || journalBalance !== 0) {
    foot.push(['', '', '', 'Total Pending Bills:', `Rs. ${totalOutstanding.toFixed(2)}`]);
    if (unallocatedBalance > 0) {
      foot.push(['', '', '', 'Advance (Unallocated):', `Rs. ${unallocatedBalance.toFixed(2)}`]);
    }
    if (journalBalance !== 0) {
      foot.push(['', '', '', 'General A/c Adjustment:', `Rs. ${journalBalance.toFixed(2)}`]);
    }
    foot.push(['', '', '', 'Net Payable:', `Rs. ${netPayable.toFixed(2)}`]);
  } else {
    foot = [['', '', '', 'Total Pending Bills:', `Rs. ${totalOutstanding.toFixed(2)}`]];
  }

  autoTable(doc, {
    startY: 65,
    head: [['Invoice No.', 'Invoice Date', 'Bill Amt', 'Recvd Amt', 'Pending Amt']],
    body: rows,
    foot: foot,
    theme: 'striped',
    headStyles: { fillColor: [234, 179, 8] },
    footStyles: { fillColor: [250, 250, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
    columnStyles: { 4: { fontStyle: 'bold' } },
  });

  const fileName = `Statement_${party.name?.replace(/\s+/g, '_')}_${today.replace(/\//g, '-')}.pdf`;
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: `Statement — ${party.name}`,
        text: `Outstanding statement for ${party.name} as of ${today}.\nNet Payable: Rs. ${netPayable.toFixed(2)}`,
        url: savedFile.uri,
        dialogTitle: 'Share Statement',
      });
    } catch (err) {
      console.error('Error sharing statement', err);
      alert('Error sharing PDF on device');
    }
  } else {
    // Web fallback: Open preview in new tab
    const blobUrl = doc.output('bloburl');
    window.open(blobUrl, '_blank');
  }
}

// ── WhatsApp direct open ──────────────────────────────────────────────────────

export function openWhatsApp(phone: string, message = '') {
  // Normalize: strip spaces/dashes, prepend +91 if no country code
  let num = phone.replace(/[\s\-().]/g, '');
  if (!num.startsWith('+')) {
    num = '+91' + num.replace(/^0/, '');
  }
  const url = `https://wa.me/${num.replace('+', '')}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
  window.open(url, '_blank');
}


// ── F11: Payment Receipt PDF ──────────────────────────────────────────────────

export async function generateAndSharePaymentReceipt(payment: any, party: any) {
  const doc = new jsPDF();
  const today = new Date(payment.payment_date).toLocaleDateString('en-IN');
  const receiptNo = `PMT-${String(payment.id).padStart(4, '0')}`;
  const modeLabel = (payment.mode || 'cash').toUpperCase();

  // Header
  doc.setFontSize(20);
  doc.text('PAYMENT RECEIPT', 105, 20, { align: 'center' });

  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 30);
  doc.text(`Receipt No: ${receiptNo}`, 140, 30);
  doc.text(`Date: ${today}`, 140, 35);
  doc.text(`Mode: ${modeLabel}`, 140, 40);

  // Divider
  doc.setDrawColor(234, 179, 8);
  doc.setLineWidth(0.5);
  doc.line(14, 46, 196, 46);

  // Party info
  doc.setFontSize(11);
  doc.setFont('', 'bold');
  doc.text('Received From:', 14, 55);
  doc.setFont('', 'normal');
  doc.setFontSize(10);
  doc.text(party?.name || 'Unknown Party', 14, 61);
  if (party?.phone) doc.text(`Phone: ${party.phone}`, 14, 66);
  if (party?.billing_city) doc.text(`City: ${party.billing_city}`, 14, 71);

  // Amount box
  doc.setFillColor(234, 179, 8);
  doc.roundedRect(14, 80, 182, 24, 4, 4, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text('Amount Received:', 20, 91);
  doc.setFontSize(18);
  doc.setFont('', 'bold');
  doc.text(`Rs. ${Number(payment.amount).toFixed(2)}`, 196, 91, { align: 'right' });
  doc.setTextColor(0, 0, 0);
  doc.setFont('', 'normal');

  // Note
  if (payment.note) {
    doc.setFontSize(10);
    doc.text(`Note: ${payment.note}`, 14, 115);
  }

  // Allocations
  if (payment.allocations && payment.allocations.length > 0) {
    autoTable(doc, {
      startY: 122,
      head: [['Invoice No.', 'Amount Applied']],
      body: payment.allocations.map((a: any) => [
        a.invoice_number,
        `Rs. ${Number(a.allocated_amount).toFixed(2)}`,
      ]),
      ...(payment.unallocated > 0
        ? { foot: [['On Account / Advance', `Rs. ${Number(payment.unallocated).toFixed(2)}`]] }
        : {}),
      theme: 'grid',
      headStyles: { fillColor: [234, 179, 8] },
      footStyles: { fillColor: [250, 250, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
    });
  } else if (Number(payment.unallocated) > 0) {
    doc.setFontSize(10);
    doc.text(`On Account / Advance: Rs. ${Number(payment.unallocated).toFixed(2)}`, 14, 122);
  }

  // Footer
  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.text('This is a computer-generated receipt. No signature required.', 105, 285, { align: 'center' });

  const fileName = `Receipt_${receiptNo}_${party?.name?.replace(/\s+/g, '_') || 'party'}.pdf`;
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });
      await Share.share({
        title: `Payment Receipt — ${party?.name}`,
        text: `Payment receipt ${receiptNo} for Rs. ${Number(payment.amount).toFixed(2)} from ${party?.name}.`,
        url: savedFile.uri,
        dialogTitle: 'Share Receipt',
      });
    } catch (err) {
      console.error('Error sharing receipt', err);
      alert('Error sharing receipt on device');
    }
  } else {
    // Web fallback: Open preview in new tab
    const blobUrl = doc.output('bloburl');
    window.open(blobUrl, '_blank');
  }
}

// ── Full Ledger Export ────────────────────────────────────────────────────────

export async function generateAndShareLedger(party: any, ledger: any[], fromDate?: string, toDate?: string) {
  const doc = new jsPDF();
  const today = new Date().toLocaleDateString('en-IN');
  const chronologicalLedger = [...ledger].sort((a, b) => {
    const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
    return dateDiff || String(a.reference).localeCompare(String(b.reference));
  });

  // Header
  doc.setFontSize(18);
  doc.text('ACCOUNT LEDGER', 105, 18, { align: 'center' });

  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 28);
  
  doc.text('Party:', 14, 38);
  doc.setFont('', 'bold');
  doc.text(party?.name || 'Unknown', 26, 38);
  doc.setFont('', 'normal');

  let periodStr = 'All Time';
  if (fromDate && toDate) periodStr = `${new Date(fromDate).toLocaleDateString('en-IN')} to ${new Date(toDate).toLocaleDateString('en-IN')}`;
  else if (fromDate) periodStr = `From ${new Date(fromDate).toLocaleDateString('en-IN')}`;
  else if (toDate) periodStr = `Until ${new Date(toDate).toLocaleDateString('en-IN')}`;
  
  doc.text(`Period: ${periodStr}`, 14, 43);
  doc.text(`Generated On: ${today}`, 140, 38);

  const tableData = chronologicalLedger.map((entry: any) => {
    let debit = '';
    let credit = '';
    const amt = Number(entry.amount);
    if (amt > 0) debit = amt.toFixed(2);
    else if (amt < 0) credit = Math.abs(amt).toFixed(2);
    
    // Add notes/narration to reference if available
    let refWithNote = entry.reference;
    if (entry.description) refWithNote += `\n(${entry.description})`;

    return [
      new Date(entry.date).toLocaleDateString('en-IN'),
      refWithNote,
      debit,
      credit,
      Number(entry.running_balance).toFixed(2)
    ];
  });

  const closingBalance = chronologicalLedger.length > 0 ? Number(chronologicalLedger[chronologicalLedger.length - 1].running_balance).toFixed(2) : '0.00';
  tableData.push(['', 'CLOSING BALANCE', '', '', closingBalance]);

  autoTable(doc, {
    startY: 55,
    head: [['Date', 'Particulars / Ref', 'Debit (Rs)', 'Credit (Rs)', 'Balance (Rs)']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [234, 179, 8] },
    alternateRowStyles: { fillColor: [250, 250, 250] },
    styles: { cellPadding: 3, fontSize: 9 },
  });

  const fileName = `Ledger_${party?.name?.replace(/\s+/g, '_')}_${today.replace(/\//g, '-')}.pdf`;
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: `Ledger — ${party.name}`,
        text: `Account Ledger for ${party.name} (${periodStr}).`,
        url: savedFile.uri,
        dialogTitle: 'Share Ledger',
      });
    } catch (err) {
      console.error('Error sharing ledger', err);
      alert('Error sharing PDF on device');
    }
  } else {
    // Web fallback: Open preview in new tab
    const blob = doc.output('blob');
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, `_blank_${Date.now()}`);
  }
}

export async function generateAndShareAgingReport(agingData: any[]) {
  const doc = new jsPDF('landscape');
  const today = new Date().toLocaleDateString('en-IN');

  doc.setFontSize(18);
  doc.text('OUTSTANDING AGING REPORT', 148, 18, { align: 'center' });

  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 28);
  doc.text(`Generated On: ${today}`, 280, 28, { align: 'right' });

  const tableData = agingData.map((row: any) => [
    row.party_name,
    Number(row.current).toFixed(2),
    Number(row.days_31_60).toFixed(2),
    Number(row.days_61_90).toFixed(2),
    Number(row.over_90).toFixed(2),
    Number(row.total).toFixed(2)
  ]);

  // Calculate totals
  const totals = agingData.reduce((acc: any, row: any) => {
    acc[0] += Number(row.current);
    acc[1] += Number(row.days_31_60);
    acc[2] += Number(row.days_61_90);
    acc[3] += Number(row.over_90);
    acc[4] += Number(row.total);
    return acc;
  }, [0, 0, 0, 0, 0]);

  tableData.push([
    'TOTAL',
    totals[0].toFixed(2),
    totals[1].toFixed(2),
    totals[2].toFixed(2),
    totals[3].toFixed(2),
    totals[4].toFixed(2)
  ]);

  autoTable(doc, {
    startY: 35,
    head: [['Party Name', '0-30 Days', '31-60 Days', '61-90 Days', '>90 Days', 'Total Balance']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [220, 38, 38] },
    alternateRowStyles: { fillColor: [250, 250, 250] },
    styles: { cellPadding: 4, fontSize: 10 },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: function(data: any) {
      if (data.row.index === tableData.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [240, 240, 240];
      }
    }
  });

  const fileName = `Aging_Report_${today.replace(/\//g, '-')}.pdf`;
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: 'Outstanding Aging Report',
        text: 'Please find attached the aging report.',
        url: savedFile.uri,
        dialogTitle: 'Share Aging Report',
      });
    } catch (err) {
      console.error('Error sharing aging report', err);
      alert('Error sharing PDF on device');
    }
  } else {
    const blob = doc.output('blob');
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, `_blank_${Date.now()}`);
  }
}

// ── Accounts Receivable (A/R) Full PDF Report ─────────────────────────────────

export async function generateAndShareARReport(arParties: any[], totalAR?: number) {
  const doc = new jsPDF();
  const today = new Date().toLocaleDateString('en-IN');

  doc.setFontSize(18);
  doc.text('ACCOUNTS RECEIVABLE (A/R) REPORT', 105, 18, { align: 'center' });

  doc.setFontSize(10);
  doc.text('Maxwell Accounting', 14, 28);
  doc.text(`Date: ${today} · ${arParties.length} Parties`, 135, 28);

  doc.setDrawColor(234, 179, 8);
  doc.setLineWidth(0.5);
  doc.line(14, 33, 196, 33);

  const sumInvoiced = arParties.reduce((s, p) => s + Number(p.total_invoiced || 0), 0);
  const sumPaid = arParties.reduce((s, p) => s + Number(p.total_paid || 0), 0);
  const sumOutstanding = totalAR !== undefined
    ? Number(totalAR)
    : arParties.reduce((s, p) => s + Number(p.outstanding || 0), 0);

  const tableData = arParties.map((p: any, idx: number) => [
    String(idx + 1),
    p.party_name || '',
    `Rs. ${Number(p.total_invoiced || 0).toFixed(2)}`,
    `Rs. ${Number(p.total_paid || 0).toFixed(2)}`,
    `Rs. ${Number(p.outstanding || 0).toFixed(2)}`,
  ]);

  tableData.push([
    '',
    `TOTAL (${arParties.length} Parties)`,
    `Rs. ${sumInvoiced.toFixed(2)}`,
    `Rs. ${sumPaid.toFixed(2)}`,
    `Rs. ${sumOutstanding.toFixed(2)}`,
  ]);

  autoTable(doc, {
    startY: 38,
    head: [['#', 'Party Name', 'Invoiced', 'Collected', 'Outstanding']],
    body: tableData,
    theme: 'striped',
    headStyles: { fillColor: [234, 179, 8], textColor: [0, 0, 0], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 74 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: function(data: any) {
      if (data.row.index === tableData.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [240, 240, 240];
      }
    },
  });

  const fileName = `AR_Report_${today.replace(/\//g, '-')}.pdf`;
  const pdfOutput = doc.output('datauristring');
  const base64Data = pdfOutput.split(',')[1];

  if (Capacitor.isNativePlatform()) {
    try {
      const savedFile = await Filesystem.writeFile({
        path: fileName,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: 'Accounts Receivable Report',
        text: 'Please find attached the Accounts Receivable (A/R) report.',
        url: savedFile.uri,
        dialogTitle: 'Share A/R Report',
      });
    } catch (err) {
      console.error('Error sharing A/R report', err);
      alert('Error sharing PDF on device');
    }
  } else {
    const blob = doc.output('blob');
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, `_blank_${Date.now()}`);
  }
}
