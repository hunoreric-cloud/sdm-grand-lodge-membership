
const PDFDocument = require('pdfkit');
const { Resend } = require('resend');

function imageBuffer(data, allowedTypes) {
  if (typeof data !== 'string') return null;

  const match = data.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match || !allowedTypes.includes(match[1])) return null;

  return Buffer.from(match[2], 'base64');
}

function createPDF(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
      info: {
        Title: 'SDM Grand Lodge - Petition for Membership',
        Author: 'SDM Grand Lodge'
      }
    });

    const chunks = [];

    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const gold = '#B89550';
    const black = '#171717';
    const left = 50;
    const right = 545;
    const width = right - left;

    function heading(text) {
      doc.moveDown(0.8);
      doc.fillColor(gold)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(text);

      doc.moveTo(left, doc.y + 5)
        .lineTo(right, doc.y + 5)
        .strokeColor(gold)
        .stroke();

      doc.moveDown(0.6);
    }

    function field(label, value) {
      doc.fillColor(black)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(label, { continued: true });

      doc.font('Helvetica')
        .text('  ' + (value || 'Not provided'), {
          width,
          lineGap: 2
        });

      doc.moveDown(0.35);
    }

    doc.fillColor(black)
      .font('Helvetica-Bold')
      .fontSize(19)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.moveDown(0.2);

    doc.fillColor(gold)
      .fontSize(12)
      .text('PETITION FOR MEMBERSHIP', { align: 'center' });

    doc.moveDown(0.3);

    doc.fontSize(9)
      .fillColor(black)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.moveDown(1.5);

    doc.font('Helvetica')
      .fontSize(10)
      .text('Completed Membership Application', { align: 'center' });

    heading('SECTION 1 - PERSONAL INFORMATION');
    field('Full Name:', data.fullName);
    field('Date of Birth:', data.dob);
    field('Age:', data.age);
    field('Occupation:', data.occupation);
    field('Location:', data.location);
    field('Telephone Number:', data.phone);
    field('Email Address:', data.email);

    if (data.photoBuffer) {
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold')
        .fontSize(9)
        .text('Passport Photograph:');

      doc.image(data.photoBuffer, left, doc.y + 5, {
        fit: [100, 115]
      });

      doc.moveDown(7);
    }

    heading('SECTION 2 - FAMILY BACKGROUND');
    field("Father's Full Name:", data.father);
    field("Mother's Full Name:", data.mother);

    heading('SECTION 3 - EDUCATIONAL BACKGROUND');
    field('Highest Level of Education:', data.education);

    heading('SECTION 4 - PERSONAL BACKGROUND');
    field(
      'Previous Lodge or Similar Organization:',
      data.previousMembership
    );

    heading('SECTION 5 - MEMBERSHIP INTEREST');
    field('Why do you want to join SDM Grand Lodge?', data.reason);

    heading("APPLICANT'S DECLARATION");

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(black)
      .text(
        'I declare that the information provided in this petition is true and complete to the best of my knowledge. I understand that submission of this petition does not automatically guarantee membership of SDM Grand Lodge.',
        { width, lineGap: 3 }
      );

    doc.moveDown(1);

    field("Applicant's Full Name:", data.declarationName);
    field('Date:', data.declarationDate);

    doc.font('Helvetica-Bold')
      .fontSize(9)
      .text("Applicant's Signature:");

    if (data.signatureBuffer) {
      doc.image(data.signatureBuffer, left, doc.y + 5, {
        fit: [190, 65]
      });

      doc.moveDown(4);
    }

    doc.moveDown(1);

    doc.moveTo(left, doc.y)
      .lineTo(right, doc.y)
      .strokeColor(gold)
      .stroke();

    doc.moveDown(0.5);

    doc.font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(black)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(gold)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.end();
  });
}

exports.handler = async function(event) {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: 'Method not allowed.'
      })
    };
  }

  try {
    if (!event.body || event.body.length > 9_000_000) {
      throw new Error(
        'The application is too large. Please use a smaller photograph.'
      );
    }

    const data = JSON.parse(event.body);

    const required = [
      'fullName',
      'dob',
      'age',
      'occupation',
      'location',
      'phone',
      'email',
      'father',
      'mother',
      'education',
      'previousMembership',
      'reason',
      'declarationName',
      'declarationDate',
      'photo',
      'signature'
    ];

    for (const key of required) {
      if (typeof data[key] !== 'string' || !data[key].trim()) {
        throw new Error('Please complete all required fields.');
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error('Please provide a valid email address.');
    }

    const recipient = process.env.ADMIN_EMAIL;
    const apiKey = process.env.RESEND_API_KEY;

    if (!recipient || !apiKey) {
      console.error('Missing email configuration.');

      throw new Error(
        'The email service is not configured yet. Please try again later.'
      );
    }

    const photoBuffer = imageBuffer(data.photo, [
      'image/jpeg',
      'image/png',
      'image/webp'
    ]);

    const signatureBuffer = imageBuffer(data.signature, [
      'image/png'
    ]);

    if (!photoBuffer || !signatureBuffer) {
      throw new Error(
        'The photograph or signature is invalid. Please upload and sign again.'
      );
    }

    const resend = new Resend(apiKey);

    const pdf = await createPDF({
      ...data,
      photoBuffer,
      signatureBuffer
    });

    const { data: emailResult, error } = await resend.emails.send({
      from: 'SDM Grand Lodge <onboarding@resend.dev>',
      to: [recipient],
      subject: 'New SDM Grand Lodge Membership Petition',
      html: `
        <p>A new membership petition has been submitted.</p>
        <p>The completed application PDF is attached.</p>
      `,
      attachments: [
        {
          filename: 'SDM_Grand_Lodge_Membership.pdf',
          content: pdf.toString('base64')
        }
      ]
    });

    if (error) {
      console.error('Resend error:', JSON.stringify(error));
      throw new Error('Email delivery failed. Please try again later.');
    }

    console.log('Membership application emailed successfully:', emailResult.id);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: true,
        message: 'Application submitted successfully.'
      })
    };

  } catch (error) {
    console.error('Submission error:', error);

    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: error.message || 'Unable to submit application.'
      })
    };
  }
};

const PDFDocument = require('pdfkit');
const { Resend } = require('resend');

function imageBuffer(data, allowedTypes) {
  if (typeof data !== 'string') return null;

  const match = data.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match || !allowedTypes.includes(match[1])) return null;

  return Buffer.from(match[2], 'base64');
}

function createPDF(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
      info: {
        Title: 'SDM Grand Lodge - Petition for Membership',
        Author: 'SDM Grand Lodge'
      }
    });

    const chunks = [];

    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const gold = '#B89550';
    const black = '#171717';
    const left = 50;
    const right = 545;
    const width = right - left;

    function heading(text) {
      doc.moveDown(0.8);
      doc.fillColor(gold)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(text);

      doc.moveTo(left, doc.y + 5)
        .lineTo(right, doc.y + 5)
        .strokeColor(gold)
        .stroke();

      doc.moveDown(0.6);
    }

    function field(label, value) {
      doc.fillColor(black)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(label, { continued: true });

      doc.font('Helvetica')
        .text('  ' + (value || 'Not provided'), {
          width,
          lineGap: 2
        });

      doc.moveDown(0.35);
    }

    doc.fillColor(black)
      .font('Helvetica-Bold')
      .fontSize(19)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.moveDown(0.2);

    doc.fillColor(gold)
      .fontSize(12)
      .text('PETITION FOR MEMBERSHIP', { align: 'center' });

    doc.moveDown(0.3);

    doc.fontSize(9)
      .fillColor(black)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.moveDown(1.5);

    doc.font('Helvetica')
      .fontSize(10)
      .text('Completed Membership Application', { align: 'center' });

    heading('SECTION 1 - PERSONAL INFORMATION');
    field('Full Name:', data.fullName);
    field('Date of Birth:', data.dob);
    field('Age:', data.age);
    field('Occupation:', data.occupation);
    field('Location:', data.location);
    field('Telephone Number:', data.phone);
    field('Email Address:', data.email);

    if (data.photoBuffer) {
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold')
        .fontSize(9)
        .text('Passport Photograph:');

      doc.image(data.photoBuffer, left, doc.y + 5, {
        fit: [100, 115]
      });

      doc.moveDown(7);
    }

    heading('SECTION 2 - FAMILY BACKGROUND');
    field("Father's Full Name:", data.father);
    field("Mother's Full Name:", data.mother);

    heading('SECTION 3 - EDUCATIONAL BACKGROUND');
    field('Highest Level of Education:', data.education);

    heading('SECTION 4 - PERSONAL BACKGROUND');
    field(
      'Previous Lodge or Similar Organization:',
      data.previousMembership
    );

    heading('SECTION 5 - MEMBERSHIP INTEREST');
    field('Why do you want to join SDM Grand Lodge?', data.reason);

    heading("APPLICANT'S DECLARATION");

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(black)
      .text(
        'I declare that the information provided in this petition is true and complete to the best of my knowledge. I understand that submission of this petition does not automatically guarantee membership of SDM Grand Lodge.',
        { width, lineGap: 3 }
      );

    doc.moveDown(1);

    field("Applicant's Full Name:", data.declarationName);
    field('Date:', data.declarationDate);

    doc.font('Helvetica-Bold')
      .fontSize(9)
      .text("Applicant's Signature:");

    if (data.signatureBuffer) {
      doc.image(data.signatureBuffer, left, doc.y + 5, {
        fit: [190, 65]
      });

      doc.moveDown(4);
    }

    doc.moveDown(1);

    doc.moveTo(left, doc.y)
      .lineTo(right, doc.y)
      .strokeColor(gold)
      .stroke();

    doc.moveDown(0.5);

    doc.font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(black)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(gold)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.end();
  });
}

exports.handler = async function(event) {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: 'Method not allowed.'
      })
    };
  }

  try {
    if (!event.body || event.body.length > 9_000_000) {
      throw new Error(
        'The application is too large. Please use a smaller photograph.'
      );
    }

    const data = JSON.parse(event.body);

    const required = [
      'fullName',
      'dob',
      'age',
      'occupation',
      'location',
      'phone',
      'email',
      'father',
      'mother',
      'education',
      'previousMembership',
      'reason',
      'declarationName',
      'declarationDate',
      'photo',
      'signature'
    ];

    for (const key of required) {
      if (typeof data[key] !== 'string' || !data[key].trim()) {
        throw new Error('Please complete all required fields.');
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error('Please provide a valid email address.');
    }

    const recipient = process.env.ADMIN_EMAIL;
    const apiKey = process.env.RESEND_API_KEY;

    if (!recipient || !apiKey) {
      console.error('Missing email configuration.');

      throw new Error(
        'The email service is not configured yet. Please try again later.'
      );
    }

    const photoBuffer = imageBuffer(data.photo, [
      'image/jpeg',
      'image/png',
      'image/webp'
    ]);

    const signatureBuffer = imageBuffer(data.signature, [
      'image/png'
    ]);

    if (!photoBuffer || !signatureBuffer) {
      throw new Error(
        'The photograph or signature is invalid. Please upload and sign again.'
      );
    }

    const resend = new Resend(apiKey);

    const pdf = await createPDF({
      ...data,
      photoBuffer,
      signatureBuffer
    });

    const { data: emailResult, error } = await resend.emails.send({
      from: 'SDM Grand Lodge <onboarding@resend.dev>',
      to: [recipient],
      subject: 'New SDM Grand Lodge Membership Petition',
      html: `
        <p>A new membership petition has been submitted.</p>
        <p>The completed application PDF is attached.</p>
      `,
      attachments: [
        {
          filename: 'SDM_Grand_Lodge_Membership.pdf',
          content: pdf.toString('base64')
        }
      ]
    });

    if (error) {
      console.error('Resend error:', JSON.stringify(error));
      throw new Error('Email delivery failed. Please try again later.');
    }

    console.log('Membership application emailed successfully:', emailResult.id);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: true,
        message: 'Application submitted successfully.'
      })
    };

  } catch (error) {
    console.error('Submission error:', error);

    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: error.message || 'Unable to submit application.'
      })
    };
  }
};

const PDFDocument = require('pdfkit');
const { Resend } = require('resend');

function imageBuffer(data, allowedTypes) {
  if (typeof data !== 'string') return null;

  const match = data.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
  );

  if (!match || !allowedTypes.includes(match[1])) return null;

  return Buffer.from(match[2], 'base64');
}

function createPDF(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
      info: {
        Title: 'SDM Grand Lodge - Petition for Membership',
        Author: 'SDM Grand Lodge'
      }
    });

    const chunks = [];

    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const gold = '#B89550';
    const black = '#171717';
    const left = 50;
    const right = 545;
    const width = right - left;

    function heading(text) {
      doc.moveDown(0.8);
      doc.fillColor(gold)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(text);

      doc.moveTo(left, doc.y + 5)
        .lineTo(right, doc.y + 5)
        .strokeColor(gold)
        .stroke();

      doc.moveDown(0.6);
    }

    function field(label, value) {
      doc.fillColor(black)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(label, { continued: true });

      doc.font('Helvetica')
        .text('  ' + (value || 'Not provided'), {
          width,
          lineGap: 2
        });

      doc.moveDown(0.35);
    }

    doc.fillColor(black)
      .font('Helvetica-Bold')
      .fontSize(19)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.moveDown(0.2);

    doc.fillColor(gold)
      .fontSize(12)
      .text('PETITION FOR MEMBERSHIP', { align: 'center' });

    doc.moveDown(0.3);

    doc.fontSize(9)
      .fillColor(black)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.moveDown(1.5);

    doc.font('Helvetica')
      .fontSize(10)
      .text('Completed Membership Application', { align: 'center' });

    heading('SECTION 1 - PERSONAL INFORMATION');
    field('Full Name:', data.fullName);
    field('Date of Birth:', data.dob);
    field('Age:', data.age);
    field('Occupation:', data.occupation);
    field('Location:', data.location);
    field('Telephone Number:', data.phone);
    field('Email Address:', data.email);

    if (data.photoBuffer) {
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold')
        .fontSize(9)
        .text('Passport Photograph:');

      doc.image(data.photoBuffer, left, doc.y + 5, {
        fit: [100, 115]
      });

      doc.moveDown(7);
    }

    heading('SECTION 2 - FAMILY BACKGROUND');
    field("Father's Full Name:", data.father);
    field("Mother's Full Name:", data.mother);

    heading('SECTION 3 - EDUCATIONAL BACKGROUND');
    field('Highest Level of Education:', data.education);

    heading('SECTION 4 - PERSONAL BACKGROUND');
    field(
      'Previous Lodge or Similar Organization:',
      data.previousMembership
    );

    heading('SECTION 5 - MEMBERSHIP INTEREST');
    field('Why do you want to join SDM Grand Lodge?', data.reason);

    heading("APPLICANT'S DECLARATION");

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(black)
      .text(
        'I declare that the information provided in this petition is true and complete to the best of my knowledge. I understand that submission of this petition does not automatically guarantee membership of SDM Grand Lodge.',
        { width, lineGap: 3 }
      );

    doc.moveDown(1);

    field("Applicant's Full Name:", data.declarationName);
    field('Date:', data.declarationDate);

    doc.font('Helvetica-Bold')
      .fontSize(9)
      .text("Applicant's Signature:");

    if (data.signatureBuffer) {
      doc.image(data.signatureBuffer, left, doc.y + 5, {
        fit: [190, 65]
      });

      doc.moveDown(4);
    }

    doc.moveDown(1);

    doc.moveTo(left, doc.y)
      .lineTo(right, doc.y)
      .strokeColor(gold)
      .stroke();

    doc.moveDown(0.5);

    doc.font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(black)
      .text('SDM GRAND LODGE', { align: 'center' });

    doc.font('Helvetica')
      .fontSize(9)
      .fillColor(gold)
      .text('MAKING GOOD MEN BETTER', { align: 'center' });

    doc.end();
  });
}

exports.handler = async function(event) {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: 'Method not allowed.'
      })
    };
  }

  try {
    if (!event.body || event.body.length > 9_000_000) {
      throw new Error(
        'The application is too large. Please use a smaller photograph.'
      );
    }

    const data = JSON.parse(event.body);

    const required = [
      'fullName',
      'dob',
      'age',
      'occupation',
      'location',
      'phone',
      'email',
      'father',
      'mother',
      'education',
      'previousMembership',
      'reason',
      'declarationName',
      'declarationDate',
      'photo',
      'signature'
    ];

    for (const key of required) {
      if (typeof data[key] !== 'string' || !data[key].trim()) {
        throw new Error('Please complete all required fields.');
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error('Please provide a valid email address.');
    }

    const recipient = process.env.ADMIN_EMAIL;
    const apiKey = process.env.RESEND_API_KEY;

    if (!recipient || !apiKey) {
      console.error('Missing email configuration.');

      throw new Error(
        'The email service is not configured yet. Please try again later.'
      );
    }

    const photoBuffer = imageBuffer(data.photo, [
      'image/jpeg',
      'image/png',
      'image/webp'
    ]);

    const signatureBuffer = imageBuffer(data.signature, [
      'image/png'
    ]);

    if (!photoBuffer || !signatureBuffer) {
      throw new Error(
        'The photograph or signature is invalid. Please upload and sign again.'
      );
    }

    const resend = new Resend(apiKey);

    const pdf = await createPDF({
      ...data,
      photoBuffer,
      signatureBuffer
    });

    const { data: emailResult, error } = await resend.emails.send({
      from: 'SDM Grand Lodge <onboarding@resend.dev>',
      to: [recipient],
      subject: 'New SDM Grand Lodge Membership Petition',
      html: `
        <p>A new membership petition has been submitted.</p>
        <p>The completed application PDF is attached.</p>
      `,
      attachments: [
        {
          filename: 'SDM_Grand_Lodge_Membership.pdf',
          content: pdf.toString('base64')
        }
      ]
    });

    if (error) {
      console.error('Resend error:', JSON.stringify(error));
      throw new Error('Email delivery failed. Please try again later.');
    }

    console.log('Membership application emailed successfully:', emailResult.id);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: true,
        message: 'Application submitted successfully.'
      })
    };

  } catch (error) {
    console.error('Submission error:', error);

    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: false,
        message: error.message || 'Unable to submit application.'
      })
    };
  }
};
