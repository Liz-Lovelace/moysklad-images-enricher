import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import mime from 'mime-types';
import { google } from 'googleapis';
import fs from 'fs/promises';

dotenv.config();

// Initialize S3 client
const s3Client = new S3Client({
  endpoint: `https://${process.env.S3_DOMAIN}`,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
  region: 'eu-central-003',
});

async function uploadBuffer(filename, buffer) {
  const command = new PutObjectCommand({
    Bucket: process.env.S3_BUCKET_NAME,
    Key: filename,
    Body: buffer,
    ACL: 'public-read',
    ContentType: mime.lookup(filename) || 'image/jpeg',
  });

  await s3Client.send(command);

  return `https://${process.env.S3_BUCKET_NAME}.${process.env.S3_DOMAIN}/${filename}`;
}

async function moyskladAPI(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${process.env.API_TOKEN}`,
      'Accept': 'application/json;charset=utf-8',
      'Accept-Encoding': 'gzip'
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }

  return await response.json();
}

async function getDownloadableImageLink(href) {
  const response = await fetch(href, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${process.env.API_TOKEN}`,
      'Accept-Encoding': 'gzip'
    },
    redirect: 'manual'
  });

  return response.headers.get('location');
}

async function getFirstImageForVariant(variantId) {
  console.log(`  Fetching images for variant ${variantId}...`);

  // Fetch images for this variant
  const imagesUrl = `https://api.moysklad.ru/api/remap/1.2/entity/variant/${variantId}/images`;
  const imagesData = await moyskladAPI(imagesUrl);

  if (!imagesData.rows || imagesData.rows.length === 0) {
    console.log(`  No images found for variant ${variantId}`);
    return null;
  }

  // Get the first image's download link
  const firstImage = imagesData.rows[0];
  const downloadLink = await getDownloadableImageLink(firstImage.meta.downloadHref);

  console.log(`  Downloading image from ${downloadLink}`);

  // Download the image
  const imageBuffer = await fetch(downloadLink).then(res => res.arrayBuffer());

  // Upload to S3
  const filename = `${variantId}-0.jpg`;
  console.log(`  Uploading to S3 as ${filename}...`);

  try {
    const s3Url = await uploadBuffer(filename, Buffer.from(imageBuffer));
    console.log(`  ✓ Uploaded: ${s3Url}`);
    return s3Url;
  } catch (error) {
    console.error(`  ✗ S3 Upload failed:`, error);
    throw error;
  }
}

async function updateGoogleSheet(rows) {
  console.log('\nUpdating Google Sheet...');

  const credentials = JSON.parse(process.env.GOOGLE_AUTH_JSON);

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const client = await auth.getClient();
  const sheets = google.sheets({ version: 'v4', auth: client });

  // Prepare values with header row
  const values = [
    ['Изображение', 'Название', 'Размеры', 'Цвет', 'Moysklad'],
    ...rows
  ];

  try {
    // Clear the existing data in the sheet
    await sheets.spreadsheets.values.clear({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: 'A1:Z',
    });

    // Write the new data to the sheet
    await sheets.spreadsheets.values.update({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: 'A1',
      valueInputOption: 'USER_ENTERED',
      resource: {
        values,
      },
    });

    console.log('✓ Data written to Google Sheet successfully.');
  } catch (error) {
    console.error('Error writing data to Google Sheet:', error);
    throw error;
  }
}

async function main() {
  console.log('Loading products from products.json...\n');

  // Load the full products data (we need the variant IDs)
  const products = JSON.parse(await fs.readFile('products.json', 'utf-8'));

  // Load the prettified data for display values
  const prettified = JSON.parse(await fs.readFile('products_prettified.json', 'utf-8'));

  // Filter products with images
  const productsWithImages = products.filter(p => {
    const imageCount = p.images?.meta?.size || 0;
    return imageCount > 0;
  });

  console.log(`Found ${productsWithImages.length} products with images\n`);

  const rows = [];

  for (let i = 0; i < productsWithImages.length; i++) {
    const product = productsWithImages[i];
    const prettyProduct = prettified[i];

    console.log(`\n[${i + 1}/${productsWithImages.length}] Processing: ${prettyProduct.name} - ${prettyProduct.color}`);

    try {
      // Get the first image and upload to S3
      const imageUrl = await getFirstImageForVariant(product.id);

      if (!imageUrl) {
        console.log(`  ⚠ Skipping - no image found`);
        continue;
      }

      // Add row to the sheet
      rows.push([
        imageUrl,
        prettyProduct.name,
        prettyProduct.dimensions,
        prettyProduct.color,
        prettyProduct.link
      ]);

      console.log(`  ✓ Added to sheet`);
    } catch (error) {
      console.error(`  ✗ Error processing product:`, error);
    }
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Processed ${rows.length} products successfully`);
  console.log('='.repeat(60));

  // Update Google Sheet
  if (rows.length > 0) {
    await updateGoogleSheet(rows);
  } else {
    console.log('\n⚠ No products to write to sheet');
  }

  console.log('\n✓ All done!');
  console.log(`\nGoogle Sheet: https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}`);
}

main().catch(console.error);
