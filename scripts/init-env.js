import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.join(__dirname, '..');
const examplePath = path.join(rootDir, '.env.example');
const envPath = path.join(rootDir, '.env');

console.log('正在检查环境配置...');

if (fs.existsSync(envPath)) {
  console.log('.env 文件已存在，跳过初始化。');
  process.exit(0);
}

if (!fs.existsSync(examplePath)) {
  console.error('未找到 .env.example 模板文件！');
  process.exit(1);
}

fs.copyFileSync(examplePath, envPath);
console.log('.env 文件创建成功！');
console.log('请编辑 .env 文件，填入 AI_API_KEY。');
