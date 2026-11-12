#!/usr/bin/env node
/**
 * Responsive Migration Script for AJR App
 * 
 * This script reads a React Native screen file and converts hardcoded pixel values
 * in StyleSheet.create blocks to use responsive utility functions (wpx, hpx, fs).
 * 
 * It also adds the import statement for responsive utilities if not already present.
 */

const fs = require('fs');
const path = require('path');

const RESPONSIVE_IMPORT = "import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';";
const RESPONSIVE_IMPORT_ROOT = "import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';";

// Properties that should scale with width
const WIDTH_PROPS = [
    'width', 'minWidth', 'maxWidth',
    'paddingLeft', 'paddingRight', 'paddingHorizontal',
    'marginLeft', 'marginRight', 'marginHorizontal',
    'left', 'right',
    'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius',
    'borderBottomLeftRadius', 'borderBottomRightRadius',
    'borderWidth', 'borderTopWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderRightWidth',
    'gap', 'columnGap', 'rowGap',
    'shadowRadius',
];

// Properties that should scale with height
const HEIGHT_PROPS = [
    'height', 'minHeight', 'maxHeight',
    'paddingTop', 'paddingBottom', 'paddingVertical',
    'marginTop', 'marginBottom', 'marginVertical',
    'top', 'bottom',
];

// Properties that use font scaling
const FONT_PROPS = [
    'fontSize', 'lineHeight', 'letterSpacing',
];

// Properties that can go either way - use width for consistency
const PADDING_MARGIN_SHORTHAND = ['padding', 'margin'];

function processFile(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    
    // Determine import path from the screen file to utils/responsive
    const screenDir = path.dirname(filePath);
    const responsiveFile = path.join(__dirname, '../responsive');
    let relImport = path.relative(screenDir, responsiveFile).replace(/\\/g, '/');
    if (!relImport.startsWith('.')) relImport = './' + relImport;
    
    const importLine = `import { wp, hp, fs as rfs, wpx, hpx } from '${relImport}';`;

    // Check if already has responsive import
    if (content.includes('responsive')) {
        console.log(`  ⏭️  Already has responsive import, skipping: ${path.basename(filePath)}`);
        return;
    }

    // Count replacements
    let replacements = 0;

    // Process StyleSheet.create blocks
    // We'll use a regex-based approach to find property: value pairs with numeric values
    const styleBlockRegex = /StyleSheet\.create\(\{([\s\S]*?)\}\);/g;
    
    content = content.replace(styleBlockRegex, (match) => {
        // Replace numeric values in style properties
        let processed = match;
        
        // Match patterns like: propertyName: 24, or propertyName: -24,
        const propValueRegex = /(\b(?:fontSize|lineHeight|letterSpacing|padding|paddingTop|paddingBottom|paddingLeft|paddingRight|paddingHorizontal|paddingVertical|margin|marginTop|marginBottom|marginLeft|marginRight|marginHorizontal|marginVertical|width|height|minWidth|maxWidth|minHeight|maxHeight|left|right|top|bottom|borderRadius|borderTopLeftRadius|borderTopRightRadius|borderBottomLeftRadius|borderBottomRightRadius|borderWidth|borderTopWidth|borderBottomWidth|borderLeftWidth|borderRightWidth|gap|columnGap|rowGap|shadowRadius)\s*:\s*)(-?\d+\.?\d*)([\s,}\n])/g;

        processed = processed.replace(propValueRegex, (m, prefix, value, suffix) => {
            const numValue = parseFloat(value);
            if (numValue === 0) return m; // Don't wrap 0 values
            
            // Extract property name
            const propName = prefix.trim().replace(/\s*:\s*$/, '');
            
            let func;
            if (FONT_PROPS.includes(propName)) {
                func = 'rfs';
            } else if (HEIGHT_PROPS.includes(propName)) {
                func = 'hpx';
            } else if (WIDTH_PROPS.includes(propName) || PADDING_MARGIN_SHORTHAND.includes(propName)) {
                func = 'wpx';
            } else {
                func = 'wpx'; // default to width scaling
            }
            
            replacements++;
            return `${prefix}${func}(${value})${suffix}`;
        });
        
        return processed;
    });

    if (replacements === 0) {
        console.log(`  ℹ️  No hardcoded values found in StyleSheet: ${path.basename(filePath)}`);
        return;
    }

    // Add import statement after the last import line
    const lastImportIndex = content.lastIndexOf("import ");
    if (lastImportIndex !== -1) {
        const endOfImport = content.indexOf('\n', content.indexOf(';', lastImportIndex));
        content = content.slice(0, endOfImport + 1) + importLine + '\n' + content.slice(endOfImport + 1);
    }

    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`  ✅ Updated ${path.basename(filePath)} — ${replacements} values converted`);
}

// Get all screen files
const screensDir = path.join(__dirname, '../../screens');
const componentsDir = path.join(__dirname, '../../components');
const files = [];

function walkDir(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walkDir(fullPath);
        } else if (entry.name.endsWith('.js') && entry.name !== 'index.js') {
            files.push(fullPath);
        }
    }
}

walkDir(screensDir);
if (fs.existsSync(componentsDir)) {
    walkDir(componentsDir);
}

console.log(`\n🔄 Processing ${files.length} files...\n`);

for (const file of files) {
    try {
        processFile(file);
    } catch (err) {
        console.error(`  ❌ Error processing ${path.basename(file)}: ${err.message}`);
    }
}

console.log('\n✨ Done!\n');
