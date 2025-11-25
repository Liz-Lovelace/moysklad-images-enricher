import dotenv from 'dotenv';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import mime from 'mime-types';
import { google } from 'googleapis';
import { getImagesForVariant, downloadImage, fetchProductsInCategories } from './moyskladAPI.js';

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

/*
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
  */

async function processImagesForVariant(variantId) {
  const images = await getImagesForVariant(variantId);
  const processedImages = [];

  for (const image of images) {
    const imageId = image.meta.href.split('/').pop();
    console.log(`  [${image.index + 1}/${images.length}] Processing image ${imageId}...`);

    try {
      // const imageBuffer = await downloadImage(image.meta.downloadHref);
      // const filename = `${imageId}.jpg`;
      // const downloadUrl = await uploadBuffer(filename, imageBuffer);
      const downloadUrl = image.meta.downloadPermanentHref;
      console.log(`    ✓ Uploaded: ${downloadUrl}`);

      processedImages.push({
        downloadUrl,
        imageId,
        index: image.index
      });
    } catch (error) {
      console.error(`    ✗ Upload failed:`, error);
      throw error;
    }
  }

  return processedImages;
}

function extractProductName(product) {
  // Only use parent product name
  return product.parentProduct?.name || '';
}

function extractDimensions(product) {
  // Only use parent product attributes with name "Размер"
  const sizeAttr = product.parentProduct?.attributes?.find(a => a.name === 'Размер');
  return sizeAttr ? sizeAttr.value : '';
}

function extractColor(product) {
  // Get all characteristics starting with "цвет"
  const colorChars = product.characteristics?.filter(c => c.name.startsWith('цвет')) || [];

  if (colorChars.length === 0) {
    return '';
  }

  // Deduplicate and join all color values with commas
  const uniqueColors = [...new Set(colorChars.map(c => c.value))];
  return uniqueColors.join(' / ');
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
    ['Изображение', 'Индекс', 'Название', 'Размеры', 'Цвет', 'Название файла', 'Moysklad'],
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
  console.log('Fetching products from Moysklad API...\n');

  // Fetch products from API
  const allProducts = await fetchProductsInCategories();


  console.log(`\nFound ${allProducts.length} products\n`);

  const rows = [];

  for (let i = 0; i < allProducts.length; i++) {
    const product = allProducts[i];

    const name = extractProductName(product);
    const dimensions = extractDimensions(product);
    const color = extractColor(product);
    const link = product.meta?.uuidHref || null;

    console.log(`\n[${i + 1}/${allProducts.length}] Processing: ${name} - ${color}`);
    console.log(`  Dimensions: ${dimensions}`);
    console.log(`  Link: ${link}`);

    try {
      // Get all images and upload to S3
      const images = await processImagesForVariant(product.id);

      if (images.length === 0) {
        console.log(`  ⚠ Skipping - no images found`);
        continue;
      }

      // Add one row per image
      for (const image of images) {
        const filename = `${product.id}_${image.index}`;
        rows.push([
          image.downloadUrl,
          image.index,
          name,
          dimensions,
          color,
          filename,
          link
        ]);
      }

      console.log(`  ✓ Added ${images.length} rows to sheet`);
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
