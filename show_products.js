import fs from 'fs/promises';

async function main() {
  // Load products
  const products = JSON.parse(await fs.readFile('products.json', 'utf-8'));

  const output = [];

  products.forEach(product => {
    // Get name
    const name = product.name;

    // Get dimensions - try characteristics first, then parent attributes
    let dimensions = null;

    // Check characteristics for "Размер"
    const sizeChar = product.characteristics?.find(c => c.name === 'Размер');
    if (sizeChar) {
      dimensions = sizeChar.value;
    } else {
      // Try to build from parent attributes
      const height = product.parentProduct?.attributes?.find(a => a.name === 'Высота')?.value;
      const width = product.parentProduct?.attributes?.find(a => a.name === 'Ширина')?.value;
      const depth = product.parentProduct?.attributes?.find(a => a.name === 'Глубина')?.value;

      if (height || width || depth) {
        dimensions = [width, depth, height].filter(Boolean).join('x');
      }
    }

    // Get colors from characteristics
    const legColor = product.characteristics?.find(c => c.name === 'цвет ножек')?.value;
    const topColor = product.characteristics?.find(c => c.name === 'цвет столешки')?.value;

    let colors = [];
    if (legColor) colors.push(`ножки: ${legColor}`);
    if (topColor) colors.push(`столешка: ${topColor}`);
    const colorString = colors.length > 0 ? colors.join(', ') : 'не указано';

    // Get image count
    const imageCount = product.images?.meta?.size || 0;

    // Format the line
    const line = `${name} | Размер: ${dimensions || 'не указано'} | Цвет: ${colorString} | Изображений: ${imageCount}`;

    output.push(line);
  });

  // Save to file
  const outputText = output.join('\n');
  await fs.writeFile('products_summary.txt', outputText, 'utf-8');

  console.log(`✓ Saved summary of ${products.length} products to products_summary.txt`);
  console.log('\nFirst 10 lines:');
  console.log('='.repeat(120));
  output.slice(0, 10).forEach(line => console.log(line));
}

main().catch(console.error);
