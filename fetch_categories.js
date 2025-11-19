import dotenv from 'dotenv';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';

dotenv.config();

const TARGET_CATEGORIES = [
  'Столы/МДФ/Andromeda',
  'Столы/МДФ/Pegasus',
  'Столы/МДФ/Монти'
];

const DATA_FILE = path.join(process.cwd(), 'products.json');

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

async function fetchAllProducts() {
  const limit = 1000;
  let offset = 0;
  const allProducts = [];

  console.log('Fetching all products...\n');

  while (true) {
    const url = `https://api.moysklad.ru/api/remap/1.2/entity/product?limit=${limit}&offset=${offset}`;
    const data = await moyskladAPI(url);
    allProducts.push(...data.rows);

    console.log(`  Fetched ${data.rows.length} products (total: ${allProducts.length})`);

    if (data.rows.length < limit) {
      break;
    }

    offset += limit;
  }

  return allProducts;
}

async function fetchAllVariants() {
  const limit = 1000;
  let offset = 0;
  const allVariants = [];

  console.log('Fetching all variants...\n');

  while (true) {
    const url = `https://api.moysklad.ru/api/remap/1.2/entity/variant?limit=${limit}&offset=${offset}`;
    const data = await moyskladAPI(url);
    allVariants.push(...data.rows);

    console.log(`  Fetched ${data.rows.length} variants (total: ${allVariants.length})`);

    if (data.rows.length < limit) {
      break;
    }

    offset += limit;
  }

  return allVariants;
}

async function fetchFromAPI() {
  // Fetch all products to build a map
  const allProducts = await fetchAllProducts();

  // Build a map of product ID to product data
  const productMap = new Map();
  allProducts.forEach(product => {
    productMap.set(product.id, product);
  });

  // Filter for target categories
  const targetProductIds = new Set();
  allProducts.forEach(product => {
    if (TARGET_CATEGORIES.includes(product.pathName)) {
      targetProductIds.add(product.id);
    }
  });

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Found ${targetProductIds.size} parent products in target categories`);
  console.log('='.repeat(60));

  // Fetch all variants
  const allVariants = await fetchAllVariants();

  // Filter variants that belong to our target products
  const products = []; // This will be our primary array of variants

  console.log('\nFiltering variants for target products...\n');

  for (const variant of allVariants) {
    if (!variant.product || !variant.product.meta) {
      continue;
    }

    // Extract product ID from the href
    const productHref = variant.product.meta.href;
    const productId = productHref.split('/').pop();

    if (targetProductIds.has(productId)) {
      const parentProduct = productMap.get(productId);

      products.push({
        // Variant-specific data (this is the primary data)
        ...variant,

        // Parent product data
        parentProduct: {
          id: parentProduct.id,
          name: parentProduct.name,
          article: parentProduct.article,
          code: parentProduct.code,
          pathName: parentProduct.pathName,
          description: parentProduct.description,
          productFolder: parentProduct.productFolder,
          archived: parentProduct.archived,
          updated: parentProduct.updated,
          attributes: parentProduct.attributes,
          images: parentProduct.images,
          files: parentProduct.files,
          supplier: parentProduct.supplier,
          buyPrice: parentProduct.buyPrice,
          weight: parentProduct.weight,
          volume: parentProduct.volume,
        }
      });
    }
  }

  return products;
}

async function saveProductsToFile(products) {
  await fs.writeFile(DATA_FILE, JSON.stringify(products, null, 2), 'utf-8');
  console.log(`\n✓ Saved ${products.length} products to ${DATA_FILE}`);
}

async function loadProductsFromFile() {
  const data = await fs.readFile(DATA_FILE, 'utf-8');
  return JSON.parse(data);
}

async function main() {
  let products;

  // UNCOMMENT THE FOLLOWING LINES TO FETCH FROM API AND SAVE TO FILE:
  // products = await fetchFromAPI();
  // await saveProductsToFile(products);

  // Load from file (default behavior)
  console.log(`Loading products from ${DATA_FILE}...`);
  products = await loadProductsFromFile();

  console.log(`\n${'='.repeat(60)}`);
  console.log(`Total variants (products): ${products.length}`);
  console.log('='.repeat(60));

  // Count by category
  const categoryCounts = {};
  products.forEach(product => {
    const category = product.parentProduct.pathName;
    categoryCounts[category] = (categoryCounts[category] || 0) + 1;
  });

  console.log('\nBreakdown by category:');
  Object.entries(categoryCounts).forEach(([category, count]) => {
    console.log(`  ${category}: ${count} variants`);
  });

  console.log('\n' + '='.repeat(60));
  console.log('EXAMPLE PRODUCT (VARIANT) WITH ALL PROPERTIES:');
  console.log('='.repeat(60));

  if (products.length > 0) {
    const exampleProduct = products[0];
    console.log(JSON.stringify(exampleProduct, null, 2));
  }

  console.log('\n' + '='.repeat(60));
  console.log('PROPERTY NAMES AND EXAMPLE VALUES:');
  console.log('='.repeat(60));

  if (products.length > 0) {
    const exampleProduct = products[0];

    // Top-level properties
    console.log('\n--- Variant-level properties ---');
    Object.keys(exampleProduct).forEach(key => {
      if (key === 'parentProduct') return; // Skip parent, will show separately

      const value = exampleProduct[key];
      let displayValue;

      if (value === null || value === undefined) {
        displayValue = String(value);
      } else if (typeof value === 'object') {
        if (Array.isArray(value)) {
          displayValue = `Array(${value.length})`;
        } else {
          displayValue = `Object with keys: ${Object.keys(value).join(', ')}`;
        }
      } else if (typeof value === 'string' && value.length > 100) {
        displayValue = value.substring(0, 100) + '...';
      } else {
        displayValue = JSON.stringify(value);
      }

      console.log(`  ${key}: ${displayValue}`);
    });

    // Parent product data
    if (exampleProduct.parentProduct) {
      console.log('\n--- Parent Product properties ---');
      Object.keys(exampleProduct.parentProduct).forEach(key => {
        const value = exampleProduct.parentProduct[key];
        let displayValue;

        if (value === null || value === undefined) {
          displayValue = String(value);
        } else if (typeof value === 'object') {
          if (Array.isArray(value)) {
            displayValue = `Array(${value.length})`;
          } else {
            displayValue = `Object with keys: ${Object.keys(value).join(', ')}`;
          }
        } else if (typeof value === 'string' && value.length > 100) {
          displayValue = value.substring(0, 100) + '...';
        } else {
          displayValue = JSON.stringify(value);
        }

        console.log(`  parentProduct.${key}: ${displayValue}`);
      });
    }

    // Characteristics (variant-specific attributes)
    if (exampleProduct.characteristics && exampleProduct.characteristics.length > 0) {
      console.log('\n--- Variant Characteristics ---');
      exampleProduct.characteristics.forEach(char => {
        console.log(`  ${char.name}: ${JSON.stringify(char.value)}`);
      });
    }

    // Sale prices
    if (exampleProduct.salePrices && exampleProduct.salePrices.length > 0) {
      console.log('\n--- Sale Prices ---');
      exampleProduct.salePrices.forEach(price => {
        const priceValue = price.value / 100; // Convert from kopecks to rubles
        console.log(`  ${price.priceType.name}: ${priceValue}`);
      });
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('SUMMARY:');
  console.log('='.repeat(60));
  console.log(`Total products (variants): ${products.length}`);
  console.log('\nSample product names:');
  products.slice(0, 10).forEach((product, i) => {
    console.log(`  ${i + 1}. ${product.name}`);
  });
}

main().catch(console.error);
