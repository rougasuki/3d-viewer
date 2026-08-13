/**
 * 3D医学可视化系统 - 主页面逻辑
 * Medical 3D Visualization System - Main Page Logic
 * 
 * 会话管理改进：
 * - 添加会话状态追踪
 * - 支持会话恢复
 * - 改进多标签页管理
 */

// 全局状态管理
const AppState = {
    dataPath: '',
    patients: [],
    subPages: new Map(), // 存储子页面信息
    settings: {
        expireDays: 30
    },
    serverIP: null, // 存储服务器IP
    serverPort: null, // 存储服务器端口
};

/**
 * 获取服务器IP信息
 */
async function fetchServerIP() {
    try {
        const response = await fetch('/api/server-ip');
        if (response.ok) {
            const data = await response.json();
            AppState.serverIP = data.ip;
            AppState.serverPort = data.port;
            console.log('[fetchServerIP] API返回:', data);
        } else {
            // API 返回错误，使用降级方案
            throw new Error('API返回错误');
        }
    } catch (e) {
        console.warn('获取服务器IP失败，使用降级方案:', e.message);
        // 降级使用当前页面IP和端口
        AppState.serverIP = window.location.hostname || 'localhost';
        // 对于标准端口（HTTP 80、HTTPS 443），不显示端口号
        const protocol = window.location.protocol;
        let port = window.location.port;
        if ((protocol === 'http:' && port === '80') ||
            (protocol === 'https:' && port === '443') ||
            port === '') {
            port = '';
        }
        AppState.serverPort = port || (protocol === 'https:' ? '443' : '80');
        console.log('[fetchServerIP] 降级方案 - IP:', AppState.serverIP, '端口:', AppState.serverPort);
    }
}

/**
 * 初始化应用
 */
async function initApp() {
    // 首先获取服务器IP
    await fetchServerIP();
    loadState();
    bindEvents();
    renderPatientsList();
    updateStats();
}

/**
 * 加载保存的状态
 */
function loadState() {
    try {
        const savedState = localStorage.getItem('3dViewerState');
        if (savedState) {
            const state = JSON.parse(savedState);
            AppState.dataPath = state.dataPath || '';
            AppState.settings = state.settings || AppState.settings;
            document.getElementById('expireDays').value = AppState.settings.expireDays;
            
            // 更新路径显示
            updatePathDisplay();
        }
    } catch (e) {
        console.error('加载状态失败:', e);
    }
}

/**
 * 更新路径显示
 */
function updatePathDisplay() {
    const display = document.getElementById('dataPathDisplay');
    const clearBtn = document.getElementById('clearPathBtn');
    const hiddenInput = document.getElementById('dataPath');
    
    // 防御性检查：如果元素不存在，直接返回
    if (!display || !hiddenInput) {
        console.warn('路径显示元素未找到');
        return;
    }
    
    hiddenInput.value = AppState.dataPath || '';
    
    if (AppState.dataPath) {
        display.innerHTML = `
            <span class="path-icon">📁</span>
            <span class="path-text">${escapeHtml(AppState.dataPath)}</span>
        `;
        display.classList.add('has-path');
        if (clearBtn) {
            clearBtn.style.display = 'inline-flex';
        }
    } else {
        display.innerHTML = `
            <span class="path-icon">📂</span>
            <span class="path-text empty">未选择文件夹</span>
        `;
        display.classList.remove('has-path');
        if (clearBtn) {
            clearBtn.style.display = 'none';
        }
    }
}

/**
 * 保存状态到本地存储
 */
function saveState() {
    try {
        const state = {
            dataPath: AppState.dataPath,
            settings: AppState.settings
        };
        localStorage.setItem('3dViewerState', JSON.stringify(state));
    } catch (e) {
        console.error('保存状态失败:', e);
    }
}

/**
 * 绑定事件监听器
 */
function bindEvents() {
    // 路径选择按钮
    document.getElementById('selectPathBtn').addEventListener('click', selectDataPath);
    
    // 清除路径按钮
    document.getElementById('clearPathBtn').addEventListener('click', clearDataPath);
    
    // 自动创建按钮
    document.getElementById('autoCreateBtn').addEventListener('click', autoCreateSubPages);
    
    // 刷新按钮
    document.getElementById('refreshBtn').addEventListener('click', () => {
        renderPatientsList();
        updateStats();
        showToast('列表已刷新', 'success');
    });
    
    // 手动创建按钮
    document.getElementById('manualCreateBtn').addEventListener('click', manualCreateSubPage);
    
    // 删除全部按钮
    document.getElementById('deleteAllBtn').addEventListener('click', deleteAllSubPages);
    
    // 自动清除按钮
    document.getElementById('autoClearBtn').addEventListener('click', autoClearExpiredSubPages);
    
    // 过期天数输入
    document.getElementById('expireDays').addEventListener('change', (e) => {
        AppState.settings.expireDays = parseInt(e.target.value) || 30;
        saveState();
    });
    
    // 模态框关闭按钮
    document.getElementById('modalClose').addEventListener('click', closeModal);
    
    // 点击模态框外部关闭
    document.getElementById('modal').addEventListener('click', (e) => {
        if (e.target.id === 'modal') closeModal();
    });
}

/**
 * 清除数据路径
 */
function clearDataPath() {
    AppState.dataPath = '';
    saveState();
    
    const display = document.getElementById('dataPathDisplay');
    const clearBtn = document.getElementById('clearPathBtn');
    
    // 防御性检查
    if (display) {
        display.innerHTML = `
            <span class="path-icon">📂</span>
            <span class="path-text empty">未选择文件夹</span>
        `;
        display.classList.remove('has-path');
    }
    if (clearBtn) {
        clearBtn.style.display = 'none';
    }
    
    const hiddenInput = document.getElementById('dataPath');
    if (hiddenInput) {
        hiddenInput.value = '';
    }
    
    showToast('路径已清除', 'info');
}

/**
 * 选择数据路径 - 使用文件夹选择对话框
 */
async function selectDataPath() {
    try {
        // 检查是否支持File System Access API
        if (window.showDirectoryPicker) {
            showLoading('正在打开文件夹选择器...');
            
            try {
                const dirHandle = await window.showDirectoryPicker({
                    mode: 'read'
                });
                
                // 获取文件夹路径
                const folderPath = dirHandle.name;
                AppState.dataPath = folderPath;
                
                // 保存路径到本地存储
                saveState();
                
                // 更新UI显示选中的路径
                updatePathDisplay();
                
                hideLoading();
                showToast(`已选择数据文件夹: ${folderPath}`, 'success');
                
            } catch (e) {
                hideLoading();
                if (e.name !== 'AbortError') {
                    showToast('选择文件夹失败: ' + e.message, 'error');
                }
            }
        } else {
            // 降级方案：使用文件夹选择输入框
            showModal('选择数据文件夹', `
                <div class="input-group" style="flex-direction: column; align-items: stretch; gap: 12px;">
                    <p>您的浏览器不支持文件夹选择器，请选择文件夹：</p>
                    <input type="file" id="manualDataPath" webkitdirectory directory multiple style="padding: 10px; border: 1px solid var(--border-color); border-radius: var(--radius-md);">
                    <p style="font-size: 12px; color: var(--text-light);">
                        提示：点击"选择文件夹"按钮选择包含患者数据的文件夹
                    </p>
                </div>
            `, [
                {
                    text: '取消',
                    class: 'btn-secondary',
                    handler: closeModal
                },
                {
                    text: '确认',
                    class: 'btn-primary',
                    handler: () => {
                        const fileInput = document.getElementById('manualDataPath');
                        if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
                            showToast('请选择文件夹', 'warning');
                            return;
                        }
                        
                        // 获取第一个文件的父文件夹路径
                        const firstFile = fileInput.files[0];
                        const fullPath = firstFile.webkitRelativePath;
                        const folderPath = fullPath.split('/')[0];

                        AppState.dataPath = folderPath;
                        saveState();
                        updatePathDisplay();
                        
                        closeModal();
                        showToast(`已设置数据文件夹: ${folderPath}`, 'success');
                    }
                }
            ]);
        }
    } catch (e) {
        showToast('选择路径失败: ' + e.message, 'error');
    }
}

/**
 * 获取指定路径下的所有患者文件夹
 * 通过后端 API 扫描目录下的所有子文件夹
 */
async function getPatientFolders(basePath) {
    const patients = [];
    
    try {
        // 如果没有提供路径，返回空数组
        if (!basePath) {
            console.log('未指定数据路径');
            return [];
        }

        // 调用后端 API 扫描目录
        console.log(`扫描目录: ${basePath}`);
        const response = await fetch(`/api/scan-directory?path=${encodeURIComponent(basePath)}`);

        if (response.ok) {
            const data = await response.json();
            if (data.folders && data.folders.length > 0) {
                // 将每个子文件夹转换为患者对象
                patients.push(...data.folders.map(folder => ({
                    name: folder.name,
                    path: folder.path,
                    isDirectory: true,
                    type: 'local'
                })));
                console.log(`找到 ${patients.length} 个患者文件夹`);
            } else {
                // 如果没有子文件夹，将当前路径作为单个患者
                const folderName = basePath.split('/').pop();
                        patients.push({
                    name: folderName,
                    path: basePath,
                    isDirectory: true,
                    type: 'local'
                });
                console.log('未找到子文件夹，使用当前路径作为患者数据');
            }
        } else {
            // 如果 API 调用失败，将当前路径作为单个患者
            const folderName = basePath.split('/').pop();
            patients.push({
                name: folderName,
                path: basePath,
                isDirectory: true,
                type: 'local'
            });
            console.log('API 调用失败，使用当前路径作为患者数据');
        }

    } catch (e) {
        console.error('获取患者文件夹失败:', e);
        // 出错时将当前路径作为单个患者
        const folderName = basePath.split('/').pop();
        patients.push({
            name: folderName,
            path: basePath,
            isDirectory: true,
            type: 'local'
        });
    }
    
    return patients;
}

/**
 * 自动创建所有子页面
 */
async function autoCreateSubPages() {
    // 使用已选择的数据路径，如果没有选择则使用演示数据
    if (!AppState.dataPath) {
        AppState.dataPath = 'patients';
        saveState();
        updatePathDisplay();
    }
    
    showLoading('正在扫描患者数据...');
    
    try {
        const patients = await getPatientFolders(AppState.dataPath);
        let created = 0;
        let skipped = 0;
        
        for (const patient of patients) {
            const subPageId = generateSubPageId(patient.name);
            
            if (!AppState.subPages.has(subPageId)) {
                // 创建新子页面
                const subPageInfo = {
                    id: subPageId,
                    name: patient.name,
                    path: patient.path,
                    type: patient.type || 'local',
                    createTime: new Date().toISOString(),
                    lastAccess: new Date().toISOString(),
                    qrCode: null
                };
                
                AppState.subPages.set(subPageId, subPageInfo);
                
                // 生成二维码
                const qrUrl = generateViewerURL(subPageId);
                subPageInfo.qrCode = await generateQRCode(qrUrl);
                
                created++;
            } else {
                skipped++;
            }
        }
        
        saveSubPages();
        renderPatientsList();
        updateStats();
        
        hideLoading();
        showToast(`创建完成！新建 ${created} 个，${skipped} 个已存在`, 'success');
        
    } catch (e) {
        hideLoading();
        showToast('自动创建失败: ' + e.message, 'error');
    }
}

/**
 * 手动创建单个子页面
 */
async function manualCreateSubPage() {
    try {
        // 如果支持文件选择API，允许用户选择文件夹
        if (window.showDirectoryPicker) {
            const dirHandle = await window.showDirectoryPicker();
            const patientName = dirHandle.name;
            
            const subPageId = generateSubPageId(patientName);
            
            if (AppState.subPages.has(subPageId)) {
                showToast('该患者的子页面已存在', 'warning');
                return;
            }
            
            const subPageInfo = {
                id: subPageId,
                name: patientName,
                path: dirHandle.name,
                type: 'local',
                createTime: new Date().toISOString(),
                lastAccess: new Date().toISOString(),
                qrCode: null
            };
            
            // 生成二维码
            const qrUrl = generateViewerURL(subPageId);
            subPageInfo.qrCode = await generateQRCode(qrUrl);
            
            AppState.subPages.set(subPageId, subPageInfo);
            saveSubPages();
            renderPatientsList();
            updateStats();
            
            showToast(`已为患者 ${patientName} 创建子页面`, 'success');
        } else {
            // 降级方案：使用文件夹选择输入框
            showModal('手动创建子页面', `
                <div class="input-group" style="flex-direction: column; align-items: stretch;">
                    <label>请选择患者数据文件夹：</label>
                    <input type="file" id="manualPatientPath" webkitdirectory directory style="padding: 10px; border: 1px solid var(--border-color); border-radius: var(--radius-md);">
                    <p style="font-size: 12px; color: var(--text-light); margin-top: 8px;">
                        提示：选择包含 ct.nii.gz 或 info.json 文件的文件夹
                    </p>
                </div>
            `, [
                {
                    text: '取消',
                    class: 'btn-secondary',
                    handler: closeModal
                },
                {
                    text: '创建',
                    class: 'btn-primary',
                    handler: async () => {
                        const fileInput = document.getElementById('manualPatientPath');
                        if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
                            showToast('请选择文件夹', 'warning');
                            return;
                        }
                        
                        // 获取第一个文件的父文件夹路径（用户选择的文件夹名称）
                        const firstFile = fileInput.files[0];
                        const fullPath = firstFile.webkitRelativePath;
                        const folderPath = fullPath.split('/')[0];
                        const folderName = folderPath;

                        const subPageId = generateSubPageId(folderName);
                        
                        if (AppState.subPages.has(subPageId)) {
                            showToast('该患者的子页面已存在', 'warning');
                            return;
                        }
                        
                        const subPageInfo = {
                            id: subPageId,
                            name: folderName,
                            path: folderPath,
                            type: 'local',
                            createTime: new Date().toISOString(),
                            lastAccess: new Date().toISOString(),
                            qrCode: null
                        };
                        
                        const qrUrl = generateViewerURL(subPageId);
                        subPageInfo.qrCode = await generateQRCode(qrUrl);
                        
                        AppState.subPages.set(subPageId, subPageInfo);
                        saveSubPages();
                        renderPatientsList();
                        updateStats();
                        
                        closeModal();
                        showToast(`已为患者 ${folderName} 创建子页面`, 'success');
                    }
                }
            ]);
        }
    } catch (e) {
        showToast('手动创建失败: ' + e.message, 'error');
    }
}

/**
 * 生成子页面ID
 * 注意：移除了时间戳，确保同一患者始终生成相同的ID，便于去重检查
 */
function generateSubPageId(patientName) {
    // 清理患者名称中的特殊字符，只保留字母、数字、下划线和连字符
    const cleanName = patientName.replace(/[^a-zA-Z0-9_-]/g, '_');
    return `viewer_${cleanName}`;
}

/**
 * 生成查看器URL - 指向 patient.html 页面
 * 使用服务器IP确保局域网可访问；公网 HTTPS 不显示端口（避免非标准端口安全提示）
 */
function generateViewerURL(subPageId) {
    const ip = AppState.serverIP || window.location.hostname;
    const port = AppState.serverPort ?? window.location.port;

    const protocol = window.location.protocol;
    let baseUrl;

    // 调试日志
    console.log('[generateViewerURL]', {
        serverIP: AppState.serverIP,
        serverPort: AppState.serverPort,
        windowPort: window.location.port,
        finalPort: port
    });

    // 标准端口（80/443）或空端口时不显示端口号，避免「非标准端口」安全提示
    const portStr = String(port || '');
    console.log('[generateViewerURL] portStr:', portStr, '-> baseUrl:', portStr === '' || portStr === '80' || portStr === '443' ? '无端口' : `:${portStr}`);

    if (portStr === '' || portStr === '80' || portStr === '443') {
        baseUrl = `${protocol}//${ip}`;
    } else {
        baseUrl = `${protocol}//${ip}:${portStr}`;
    }

    return `${baseUrl}/patient.html?viewer=${subPageId}`;
}

/**
 * 生成二维码
 */
async function generateQRCode(text) {
    try {
        // 使用QRCode库生成二维码
        if (typeof QRCode !== 'undefined') {
            return new Promise((resolve) => {
                const container = document.createElement('div');
                container.style.display = 'none';
                document.body.appendChild(container);
                
                new QRCode(container, {
                    text: text,
                    width: 200,
                    height: 200,
                    colorDark: '#000000',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.M
                });
                
                const canvas = container.querySelector('canvas');
                const dataUrl = canvas ? canvas.toDataURL('image/png') : '';
                document.body.removeChild(container);
                resolve(dataUrl);
            });
        } else {
            // 降级：返回占位符
            return createPlaceholderQR(text);
        }
    } catch (e) {
        console.error('生成二维码失败:', e);
        return createPlaceholderQR(text);
    }
}

/**
 * 创建占位符二维码
 */
function createPlaceholderQR(text) {
    // 创建一个简单的占位符图像
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    
    // 绘制背景
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 200, 200);
    
    // 绘制简单图案代表二维码
    ctx.fillStyle = '#000000';
    
    // 角落标记
    ctx.fillRect(10, 10, 60, 60);
    ctx.fillRect(10, 10, 15, 15);
    ctx.fillRect(55, 10, 15, 15);
    ctx.fillRect(10, 55, 15, 15);
    
    ctx.fillRect(130, 10, 60, 60);
    ctx.fillRect(130, 10, 15, 15);
    ctx.fillRect(175, 10, 15, 15);
    ctx.fillRect(130, 55, 15, 15);
    
    ctx.fillRect(10, 130, 60, 60);
    ctx.fillRect(10, 130, 15, 15);
    ctx.fillRect(55, 130, 15, 15);
    ctx.fillRect(10, 175, 15, 15);
    
    // 中心数据区（简化）
    for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 6; j++) {
            if ((i + j) % 2 === 0) {
                ctx.fillRect(80 + i * 7, 80 + j * 7, 6, 6);
            }
        }
    }
    
    return canvas.toDataURL('image/png');
}

/**
 * 保存子页面信息
 */
function saveSubPages() {
    try {
        const data = {};
        AppState.subPages.forEach((value, key) => {
            data[key] = value;
        });
        localStorage.setItem('3dViewerSubPages', JSON.stringify(data));
    } catch (e) {
        console.error('保存子页面信息失败:', e);
    }
}

/**
 * 加载子页面信息
 */
function loadSubPages() {
    try {
        const data = localStorage.getItem('3dViewerSubPages');
        if (data) {
            const parsed = JSON.parse(data);
            Object.entries(parsed).forEach(([key, value]) => {
                AppState.subPages.set(key, value);
            });
        }
    } catch (e) {
        console.error('加载子页面信息失败:', e);
    }
}

/**
 * 渲染患者列表
 */
function renderPatientsList() {
    loadSubPages();
    const container = document.getElementById('patientsList');
    
    if (AppState.subPages.size === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <span class="empty-icon">📋</span>
                <p>暂无患者子页面</p>
                <p class="hint">请选择数据路径并创建子页面</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = '';
    
    AppState.subPages.forEach((info, id) => {
        const card = createPatientCard(info);
        container.appendChild(card);
    });
}

/**
 * 创建患者卡片
 */
function createPatientCard(info) {
    const card = document.createElement('div');
    card.className = 'patient-card';
    
    const createTime = new Date(info.createTime);
    const lastAccess = new Date(info.lastAccess);
    const isExpired = checkExpired(info.lastAccess);
    
    card.innerHTML = `
        <div class="patient-card-header">
            <div class="patient-avatar">${info.name.charAt(0).toUpperCase()}</div>
            <div class="patient-info-header">
                <h4>${escapeHtml(info.name)}</h4>
                <span>${isExpired ? '已过期' : '活跃'}</span>
            </div>
        </div>
        <div class="patient-card-body">
            <div class="patient-stat">
                <label>创建时间：</label>
                <span>${formatDate(createTime)}</span>
            </div>
            <div class="patient-stat">
                <label>最后访问：</label>
                <span>${formatDate(lastAccess)}</span>
            </div>
            <div class="patient-stat">
                <label>类型：</label>
                <span>${info.type === 'demo' ? '演示数据' : '本地数据'}</span>
            </div>
        </div>
        <div class="patient-actions">
            <button class="btn btn-primary btn-sm open-viewer">打开</button>
            <button class="btn btn-info btn-sm show-qr">二维码</button>
            <button class="btn btn-danger btn-sm delete-btn">删除</button>
        </div>
    `;
    
    // 绑定事件
    card.querySelector('.open-viewer').addEventListener('click', (e) => {
        e.stopPropagation();
        openViewer(info.id);
    });
    
    card.querySelector('.show-qr').addEventListener('click', (e) => {
        e.stopPropagation();
        showQRCode(info);
    });
    
    card.querySelector('.delete-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeleteSubPage(info.id, info.name);
    });
    
    return card;
}

/**
 * 打开查看器
 */
function openViewer(subPageId) {
    const url = generateViewerURL(subPageId);
    window.open(url, '_blank');
    
    // 更新最后访问时间
    const info = AppState.subPages.get(subPageId);
    if (info) {
        info.lastAccess = new Date().toISOString();
        saveSubPages();
    }
}

/**
 * 下载带背景的二维码图片（以 qrcode_background.png 为底图，二维码居中）
 */
const QRCODE_BACKGROUND_URL = '/qrcode_background.png';

function downloadQRCodeWithBackground(info) {
    if (!info || !info.qrCode) {
        showToast('暂无二维码可下载', 'warning');
        return;
    }
    const imgBg = new Image();
    const imgQR = new Image();
    imgBg.onerror = () => {
        showToast('背景图加载失败，请确保 qrcode_background.png 在项目根目录', 'error');
    };
    imgQR.onerror = () => {
        showToast('二维码图片加载失败', 'error');
    };
    imgBg.onload = () => {
        imgQR.src = info.qrCode;
        imgQR.onload = () => {
            const w = imgBg.naturalWidth;
            const h = imgBg.naturalHeight;
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(imgBg, 0, 0);
            // 将二维码绘制在图片中央，占画布约 50% 宽高（与背景中央白框匹配）
            const qrSize = Math.min(w, h) * 0.5;
            const x = (w - qrSize) / 2;
            const y = (h - qrSize) / 2;
            ctx.drawImage(imgQR, x, y, qrSize, qrSize);
            canvas.toBlob((blob) => {
                if (!blob) {
                    showToast('生成图片失败', 'error');
                    return;
                }
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `二维码_${(info.name || '患者').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_')}.png`;
                a.click();
                URL.revokeObjectURL(a.href);
                showToast('已下载带背景的二维码图片', 'success');
            }, 'image/png');
        };
    };
    imgBg.src = QRCODE_BACKGROUND_URL;
}

/**
 * 显示二维码
 */
function showQRCode(info) {
    showModal(`患者 ${escapeHtml(info.name)} 的二维码`, `
        <div style="text-align: center;">
            <div style="margin-bottom: 16px;">
                <h4 style="margin-bottom: 8px;">二维码</h4>
                ${info.qrCode ? `<img src="${info.qrCode}" alt="二维码" style="max-width: 200px;">` : '<p>暂无二维码</p>'}
            </div>
            <p style="margin-top: 16px; font-size: 12px; color: var(--text-light);">
                提示：右键点击二维码可保存图片；点击「下载」可保存带背景的二维码图
            </p>
        </div>
    `, [
        {
            text: '下载',
            class: 'btn-primary',
            handler: () => {
                downloadQRCodeWithBackground(info);
            }
        },
        {
            text: '关闭',
            class: 'btn-secondary',
            handler: closeModal
        }
    ]);
}

/**
 * 确认删除子页面
 */
function confirmDeleteSubPage(subPageId, patientName) {
    showModal('确认删除', `
        <p>确定要删除患者 <strong>${escapeHtml(patientName)}</strong> 的子页面吗？</p>
        <p style="color: var(--text-light); font-size: 12px; margin-top: 8px;">
            此操作不可恢复，但不会删除原始数据文件夹。
        </p>
    `, [
        {
            text: '取消',
            class: 'btn-secondary',
            handler: closeModal
        },
        {
            text: '删除',
            class: 'btn-danger',
            handler: () => {
                AppState.subPages.delete(subPageId);
                saveSubPages();
                renderPatientsList();
                updateStats();
                closeModal();
                showToast(`已删除患者 ${patientName} 的子页面`, 'success');
            }
        }
    ]);
}

/**
 * 删除所有子页面
 */
function deleteAllSubPages() {
    if (AppState.subPages.size === 0) {
        showToast('没有要删除的子页面', 'warning');
        return;
    }
    
    showModal('确认删除全部', `
        <p>确定要删除所有 <strong>${AppState.subPages.size}</strong> 个子页面吗？</p>
        <p style="color: var(--danger-color); font-size: 12px; margin-top: 8px;">
            警告：此操作将删除所有患者子页面，且不可恢复！
        </p>
    `, [
        {
            text: '取消',
            class: 'btn-secondary',
            handler: closeModal
        },
        {
            text: '删除全部',
            class: 'btn-danger',
            handler: () => {
                AppState.subPages.clear();
                saveSubPages();
                renderPatientsList();
                updateStats();
                closeModal();
                showToast('已删除所有子页面', 'success');
            }
        }
    ]);
}

/**
 * 自动清除过期子页面
 */
function autoClearExpiredSubPages() {
    const expireDays = AppState.settings.expireDays;
    let removed = 0;
    
    AppState.subPages.forEach((info, id) => {
        if (checkExpired(info.lastAccess, expireDays)) {
            AppState.subPages.delete(id);
            removed++;
        }
    });
    
    if (removed > 0) {
        saveSubPages();
        renderPatientsList();
        updateStats();
    }
    
    showToast(`已清除 ${removed} 个过期子页面`, 'success');
}

/**
 * 检查是否过期
 */
function checkExpired(lastAccessTime, days = null) {
    const daysToUse = days || AppState.settings.expireDays;
    const lastAccess = new Date(lastAccessTime);
    const now = new Date();
    const diffDays = (now - lastAccess) / (1000 * 60 * 60 * 24);
    return diffDays > daysToUse;
}

/**
 * 更新统计信息
 */
function updateStats() {
    loadSubPages();
    const total = AppState.subPages.size;
    const expired = Array.from(AppState.subPages.values())
        .filter(info => checkExpired(info.lastAccess)).length;
    const active = total - expired;
    
    document.getElementById('totalPatients').textContent = total;
    document.getElementById('activePatients').textContent = active;
    document.getElementById('expiredPatients').textContent = expired;
}

/**
 * 显示模态框
 */
function showModal(title, content, buttons = []) {
    const modal = document.getElementById('modal');
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');
    
    modalTitle.textContent = title;
    modalBody.innerHTML = content;
    
    // 清除旧的按钮
    const existingButtons = modalBody.querySelectorAll('.modal-actions');
    existingButtons.forEach(el => el.remove());
    
    // 添加新按钮
    if (buttons.length > 0) {
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'modal-actions';
        actionsDiv.style.cssText = 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border-color);';
        
        buttons.forEach(btn => {
            const button = document.createElement('button');
            button.className = `btn ${btn.class || 'btn-primary'}`;
            button.textContent = btn.text;
            button.addEventListener('click', btn.handler);
            actionsDiv.appendChild(button);
        });
        
        modalBody.appendChild(actionsDiv);
    }
    
    modal.classList.add('active');
}

/**
 * 关闭模态框
 */
function closeModal() {
    document.getElementById('modal').classList.remove('active');
}

/**
 * 显示加载状态
 */
function showLoading(text = '加载中...') {
    const overlay = document.getElementById('loadingOverlay');
    document.getElementById('loadingText').textContent = text;
    overlay.classList.add('active');
}

/**
 * 隐藏加载状态
 */
function hideLoading() {
    document.getElementById('loadingOverlay').classList.remove('active');
}

/**
 * 显示消息提示
 */
function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

/**
 * 格式化日期
 */
function formatDate(date) {
    return date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

/**
 * HTML转义
 */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', initApp);

