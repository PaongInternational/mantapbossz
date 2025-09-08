import { createClient } from '@supabase/supabase-js';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { Octokit } from '@octokit/rest';
import JSZip from 'jszip';
import formidable from 'formidable';

// Pastikan variabel lingkungan ini diatur di Vercel
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Klien Supabase & GitHub
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const octokit = new Octokit({ auth: GITHUB_TOKEN });
const gemini = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = gemini.getGenerativeModel({ model: "gemini-1.5-flash" });

// Fungsi untuk membersihkan input dari HTML
function sanitizeInput(fields) {
    const sanitized = {};
    for (const key in fields) {
        if (Object.hasOwnProperty.call(fields, key)) {
            const value = String(fields[key]).replace(/<\/?[^>]+(>|$)/g, "");
            sanitized[key] = value;
        }
    }
    return sanitized;
}

// Fungsi utama untuk menangani semua permintaan
export default async function (request) {
    const url = new URL(request.url);

    // Endpoint untuk AI Bot
    if (url.pathname === '/api/bot-ai' && request.method === 'POST') {
        const { prompt } = await request.json();
        if (!prompt) {
            return new Response(JSON.stringify({ error: "Prompt tidak boleh kosong." }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' }
            });
        }
        try {
            const result = await model.generateContent(prompt);
            const response = await result.response;
            const text = response.text();
            return new Response(JSON.stringify({ response: text }), {
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (e) {
            console.error("Kesalahan AI:", e);
            return new Response(JSON.stringify({ error: "Terjadi kesalahan saat menghubungi bot." }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    }

    // Endpoint untuk Deployment
    if (url.pathname === '/api/deploy' && request.method === 'POST') {
        const form = formidable({});
        const [fields, files] = await form.parse(request);

        try {
            const sanitizedFields = sanitizeInput(fields);
            const { username, repoName } = sanitizedFields;

            if (!username || !repoName || !files['file'][0]) {
                return new Response('Data tidak lengkap.', { status: 400 });
            }

            const zipFile = files['file'][0];
            const zip = new JSZip();
            const zipData = await zipFile.arrayBuffer();
            const loadedZip = await zip.loadAsync(zipData);

            const filePromises = [];
            loadedZip.forEach((relativePath, zipEntry) => {
                if (!zipEntry.dir) {
                    filePromises.push(
                        zipEntry.async('string').then(content => ({
                            path: relativePath,
                            content: content
                        }))
                    );
                }
            });
            
            // Membuat repositori baru
            try {
                await octokit.repos.createForAuthenticatedUser({
                    name: repoName,
                    description: `Proyek di-deploy oleh PaongDev Deployer`
                });
            } catch (e) {
                // Jika repo sudah ada, lewati
                if (e.status !== 422) {
                    throw e;
                }
            }

            const extractedFiles = await Promise.all(filePromises);

            for (const file of extractedFiles) {
                await octokit.repos.createOrUpdateFileContents({
                    owner: username,
                    repo: repoName,
                    path: file.path,
                    message: `Menambahkan file ${file.path} via PaongDev`,
                    content: Buffer.from(file.content).toString('base64'),
                    committer: { name: 'PaongDev', email: 'paongdev@example.com' },
                    author: { name: 'PaongDev', email: 'paongdev@example.com' }
                });
            }
            
            // Simpan ke database Supabase
            await supabase.from('projects').insert([{ title: repoName, description: 'Proyek berhasil di-deploy', created_at: new Date().toISOString() }]);

            return new Response('Proyek berhasil di-deploy!', { status: 200 });
        } catch (e) {
            console.error("Kesalahan deployment:", e);
            return new Response(`Kesalahan deployment: ${e.message}`, { status: 500 });
        }
    }

    // Endpoint untuk data proyek dari Supabase
    if (url.pathname === '/api/projects' && request.method === 'GET') {
        const { data, error } = await supabase.from('projects').select('title, description, created_at');
        if (error) {
            return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    // Endpoint untuk melayani halaman utama
    if (url.pathname === '/') {
        // Melacak pengunjung
        const ip = request.headers.get('x-forwarded-for') || request.connection.remoteAddress;
        const userAgent = request.headers.get('user-agent');
        await supabase.from('visitors').upsert({ ip_address: ip, user_agent: userAgent });

        const htmlContent = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>PaongDev - Deployer V1.0</title>
                <script src="https://cdn.tailwindcss.com"></script>
                <style>
                    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap');
                    body { font-family: 'Inter', sans-serif; }
                    .card {
                        background-color: #1a202c; border: 1px solid #2d3748; border-radius: 0.5rem;
                        padding: 1.5rem; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
                    }
                    .btn {
                        padding: 0.75rem 1.5rem; border-radius: 0.5rem; font-weight: 600;
                        transition: all 0.2s ease-in-out;
                    }
                    .btn-primary { background-color: #4299e1; color: white; }
                    .btn-primary:hover { background-color: #3182ce; }
                    .input-field {
                        background-color: #2d3748; color: white; border: 1px solid #4a5568;
                        border-radius: 0.5rem; padding: 0.75rem; width: 100%;
                    }
                    .file-input-label {
                        display: block; width: 100%; text-align: center; border: 2px dashed #4a5568;
                        padding: 2rem; border-radius: 0.5rem; cursor: pointer;
                        transition: all 0.2s ease-in-out;
                    }
                    .file-input-label:hover { border-color: #4299e1; }
                </style>
            </head>
            <body class="bg-gray-900 text-white min-h-screen flex items-center justify-center p-4">
                <div class="container mx-auto max-w-2xl">
                    <div class="card">
                        <h1 class="text-3xl font-bold mb-4 text-center">PaongDev Deployer V1.0</h1>
                        <p class="text-gray-400 mb-6 text-center">
                            Alat sederhana untuk deploy proyek Anda ke GitHub dan berbincang dengan AI.
                        </p>
                        
                        <!-- Form Unggah & Deploy -->
                        <div class="space-y-4">
                            <h2 class="text-xl font-bold">Unggah & Deploy</h2>
                            <form id="deployForm" class="space-y-4">
                                <div class="flex flex-col md:flex-row gap-4">
                                    <input type="text" id="githubUsername" name="username" placeholder="Nama Pengguna GitHub" class="input-field flex-1" required>
                                    <input type="text" id="repoName" name="repoName" placeholder="Nama Repositori Baru" class="input-field flex-1" required>
                                </div>
                                <label for="projectZip" class="file-input-label">
                                    <svg xmlns="http://www.w3.org/2000/svg" class="mx-auto h-12 w-12 text-gray-400" viewBox="0 0 24 24" fill="currentColor">
                                        <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm0 18c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8zm0-13a1 1 0 0 1 1 1v5h3a1 1 0 0 1 0 2h-3v3a1 1 0 0 1-2 0v-3H8a1 1 0 0 1 0-2h3V7a1 1 0 0 1 1-1z"/>
                                    </svg>
                                    <span class="mt-2 text-sm font-medium text-gray-400">Tarik & Lepas file .zip di sini, atau klik untuk memilih.</span>
                                </label>
                                <input type="file" id="projectZip" name="file" class="hidden" required>
                                <button type="submit" class="btn btn-primary w-full" id="deployBtn">Deploy Proyek</button>
                            </form>
                            <div id="statusMessage" class="mt-4 p-4 rounded-md text-sm font-medium hidden"></div>
                        </div>

                        <hr class="my-6 border-gray-700">

                        <!-- Tanya Bot AI -->
                        <div class="space-y-4">
                            <h2 class="text-xl font-bold">Tanya Bot AI PaongDev</h2>
                            <textarea id="aiPrompt" rows="4" placeholder="Tulis pertanyaan Anda di sini..." class="input-field"></textarea>
                            <button id="askAiBtn" class="btn btn-primary w-full">Tanya Bot</button>
                            <div id="aiResponse" class="bg-gray-800 p-4 rounded-md whitespace-pre-wrap"></div>
                        </div>

                        <hr class="my-6 border-gray-700">

                        <!-- Daftar Proyek -->
                        <div class="space-y-4">
                            <h2 class="text-xl font-bold">Proyek yang Di-deploy</h2>
                            <ul id="projectList" class="space-y-2"></ul>
                        </div>
                    </div>
                </div>
                <script>
                    const deployForm = document.getElementById('deployForm');
                    const projectZipInput = document.getElementById('projectZip');
                    const fileInputLabel = document.querySelector('.file-input-label');
                    const statusMessage = document.getElementById('statusMessage');
                    const askAiBtn = document.getElementById('askAiBtn');
                    const aiPrompt = document.getElementById('aiPrompt');
                    const aiResponseDiv = document.getElementById('aiResponse');
                    const projectList = document.getElementById('projectList');

                    // Tampilkan nama file yang dipilih
                    projectZipInput.addEventListener('change', (e) => {
                        const fileName = e.target.files[0] ? e.target.files[0].name : 'Tarik & Lepas file .zip di sini, atau klik untuk memilih.';
                        fileInputLabel.querySelector('span').textContent = fileName;
                    });

                    // Fungsi untuk mengambil dan menampilkan daftar proyek
                    async function fetchProjects() {
                        try {
                            const response = await fetch('/api/projects');
                            const projects = await response.json();
                            projectList.innerHTML = '';
                            if (projects && projects.length > 0) {
                                projects.forEach(project => {
                                    const li = document.createElement('li');
                                    li.className = 'p-4 bg-gray-800 rounded-md';
                                    li.innerHTML = \`<p class="font-semibold">\${project.title}</p><p class="text-gray-400 text-sm">Di-deploy pada: \${new Date(project.created_at).toLocaleString()}</p>\`;
                                    projectList.appendChild(li);
                                });
                            } else {
                                projectList.innerHTML = '<li class="text-center text-gray-500">Belum ada proyek yang di-deploy.</li>';
                            }
                        } catch (error) {
                            console.error('Gagal memuat proyek:', error);
                        }
                    }

                    // Event listener untuk form deployment
                    deployForm.addEventListener('submit', async function(e) {
                        e.preventDefault();
                        statusMessage.classList.add('hidden');
                        statusMessage.className = 'mt-4 p-4 rounded-md text-sm font-medium';
                        statusMessage.textContent = 'Mulai deployment...';
                        statusMessage.classList.remove('hidden');

                        const formData = new FormData(deployForm);
                        const deployBtn = document.getElementById('deployBtn');
                        deployBtn.disabled = true;
                        deployBtn.textContent = 'Sedang Deploy...';

                        try {
                            const response = await fetch('/api/deploy', {
                                method: 'POST',
                                body: formData
                            });
                            const result = await response.text();
                            if (response.ok) {
                                statusMessage.textContent = result;
                                statusMessage.classList.add('bg-green-500', 'text-white');
                                await fetchProjects();
                            } else {
                                statusMessage.textContent = \`Gagal deploy: \${result}\`;
                                statusMessage.classList.add('bg-red-500', 'text-white');
                            }
                        } catch (error) {
                            statusMessage.textContent = 'Terjadi kesalahan jaringan atau server.';
                            statusMessage.classList.add('bg-red-500', 'text-white');
                        } finally {
                            deployBtn.disabled = false;
                            deployBtn.textContent = 'Deploy Proyek';
                        }
                    });

                    // Event listener untuk Bot AI
                    askAiBtn.addEventListener('click', async function() {
                        const prompt = aiPrompt.value;
                        aiResponseDiv.textContent = 'Bot sedang berpikir...';
                        try {
                            const response = await fetch('/api/bot-ai', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ prompt: prompt })
                            });
                            const result = await response.json();
                            if (response.ok) {
                                aiResponseDiv.textContent = result.response;
                            } else {
                                aiResponseDiv.textContent = \`Error: \${result.error}\`;
                            }
                        } catch (error) {
                            aiResponseDiv.textContent = 'Terjadi kesalahan saat menghubungi bot.';
                        }
                    });

                    // Muat proyek saat halaman dimuat
                    window.onload = fetchProjects;
                </script>
            </body>
            </html>
        `;
        return new Response(htmlContent, {
            headers: { 'Content-Type': 'text/html' },
        });
    }

    // Jika path tidak ditemukan
    return new Response("404: Not Found", { status: 404 });
                                }
