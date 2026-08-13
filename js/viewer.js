/**
 * 3D医学可视化系统 - 患者查看器逻辑
 *
 * 后端通过 VTK 无头渲染，将 3D 画面与 CT 切片以 base64 帧流通过
 * Socket.IO 推送到本页，前端仅负责显示与交互事件转发。
 */

// 视图状态
const ViewerState = {
    patientId: null,
    patientName: '',
    patientPath: '',
    currentTask: 'total',
    socket: null,
    connected: false,
    streaming: false,
    labelOpacityStates: {},
    patientInfo: null,
    loadingProgressTimeout: null,
};

// 各任务的中文名称
const TASK_NAMES = { liver: '肝部', kidney: '肾部', lung: '肺部', brain: '脑部' };

window.ViewerState = ViewerState;

async function initViewer() {
    const urlParams = new URLSearchParams(window.location.search);
    const viewerParam = urlParams.get('viewer');

    if (!viewerParam) {
        showToast('缺少患者信息参数', 'error');
        showPatientNotFound();
        return;
    }

    ViewerState.patientId = viewerParam;
    ViewerState.patientName = parsePatientName(viewerParam);
    ViewerState.patientPath = `patients/${ViewerState.patientName}`;

    updatePatientInfo();
    bindEvents();
    initWebSocket();
}

/**
 * 从 viewer 参数解析患者文件夹名。
 * 兼容旧格式 viewer_xxx 与时间戳后缀 viewer_xxx_1770724061375。
 */
function parsePatientName(viewerParam) {
    let name = viewerParam;
    if (name.includes('/') || name.includes('\\')) {
        name = name.split(/[\\/]/).pop();
    }
    name = name.replace(/^viewer_/, '');
    return name.replace(/_\d{10,13}$/, '');
}

function initWebSocket() {
    ViewerState.socket = io({
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 20000,
    });

    // 页面关闭/刷新时主动断开连接
    window.addEventListener('beforeunload', () => {
        if (ViewerState.socket && ViewerState.socket.connected) ViewerState.socket.disconnect();
    });

    ViewerState.socket.on('connect', () => {
        ViewerState.connected = true;
        updateConnectionStatus('connected', '已连接');

        showLoadingProgress();
        updateLoadingProgress({ status: 'starting', message: '正在连接服务器...' });

        ViewerState.socket.emit('load_patient', {
            patient_path: ViewerState.patientPath,
            task_name: ViewerState.currentTask,
        });
    });

    ViewerState.socket.on('disconnect', (reason) => {
        ViewerState.connected = false;
        updateConnectionStatus('disconnected', '连接断开: ' + reason);
    });

    ViewerState.socket.on('connect_error', () => {
        ViewerState.connected = false;
        updateConnectionStatus('error', '连接失败');
        showToast('无法连接到渲染服务器，请刷新页面重试', 'error');
    });

    ViewerState.socket.on('patient_loaded', (data) => {
        if (ViewerState.loadingProgressTimeout) {
            clearInterval(ViewerState.loadingProgressTimeout);
            ViewerState.loadingProgressTimeout = null;
        }
        if (data && data.success) {
            showToast('患者数据加载成功', 'success');
            startStreaming();
        } else {
            showToast('加载患者数据失败: ' + (data?.error || '未知错误'), 'error');
            hideLoadingProgress();
        }
    });

    ViewerState.socket.on('patient_info', (data) => {
        if (!data) return;
        ViewerState.patientInfo = data;
        updatePatientInfoDisplay(data);
        // 根据后端返回的当前任务更新任务按钮状态
        if (data.current_task && TASK_NAMES[data.current_task]) {
            ViewerState.currentTask = data.current_task;
            setActiveTask(data.current_task);
        }
    });

    ViewerState.socket.on('labels', (data) => {
        if (data && data.labels) initOrganControls(data.labels);
    });

    ViewerState.socket.on('video_frame', (data) => {
        if (data && data.frame) displayVideoFrame(data.frame);
    });

    ViewerState.socket.on('ct_slice', (data) => {
        if (data && data.slice) displayCTSlice(data);
        else if (data && data.error) console.error('CT切片加载失败:', data.error);
    });

    ViewerState.socket.on('streaming_status', (data) => {
        ViewerState.streaming = data.status === 'started';
    });

    ViewerState.socket.on('init_progress', (data) => {
        updateLoadingProgress(data);
        if (data.status === 'completed') {
            hideLoadingProgress();
        } else if (data.status === 'error') {
            showToast('初始化失败: ' + data.message, 'error');
            hideLoadingProgress();
        }
    });

    ViewerState.socket.on('opacity_response', (data) => {
        if (data.success && data.organ_id !== undefined) {
            updateOrganOpacityDisplay(data.organ_id, data.state, data.opacity);
        }
    });
}

function startStreaming() {
    if (ViewerState.socket && ViewerState.connected) {
        updateRenderSize();
        ViewerState.socket.emit('start_streaming');
        ViewerState.streaming = true;
    }
}

function stopStreaming() {
    if (ViewerState.socket && ViewerState.connected) {
        ViewerState.socket.emit('stop_streaming');
        ViewerState.streaming = false;
    }
}

function displayVideoFrame(frameData) {
    const img = document.getElementById('renderFrame');
    if (img) {
        img.src = 'data:image/png;base64,' + frameData;
        img.style.display = 'block';
        img.style.backgroundColor = 'transparent';
    }
}

/* ======================================================================
 * 交互：旋转 / 缩放 / 平移
 * ====================================================================== */
const ImageTransform = { scale: 1, touchStartDistance: 0, initialScale: 1 };
const rotationState = { lastX: 0, lastY: 0, isRotating: false };
const touchRotationState = { isRotating: false, lastX: 0, lastY: 0, lastTime: 0, velocityX: 0, velocityY: 0 };
const TOUCH_CONFIG = { sensitivity: 0.3, minDelta: 3, inertiaDecay: 0.95, maxVelocity: 15 };
const ROTATION_SENSITIVITY = 0.3;

function applyImageTransform() {
    const img = document.getElementById('renderFrame');
    if (img) {
        img.style.transform = `scale(${ImageTransform.scale})`;
        img.style.transformOrigin = 'center center';
    }
}

function handleWheel(event) {
    event.preventDefault();
    ImageTransform.scale *= event.deltaY > 0 ? 0.9 : 1.1;
    ImageTransform.scale = Math.max(0.1, Math.min(5, ImageTransform.scale));
    applyImageTransform();
}

function handleMouseDown(event) {
    if (event.button === 0 || event.button === 2) {
        rotationState.isRotating = true;
        rotationState.lastX = event.clientX;
        rotationState.lastY = event.clientY;
    }
}

function handleMouseMove(event) {
    if (!rotationState.isRotating) return;
    const deltaX = event.clientX - rotationState.lastX;
    const deltaY = event.clientY - rotationState.lastY;
    if (Math.abs(deltaX) < 1 && Math.abs(deltaY) < 1) {
        rotationState.lastX = event.clientX;
        rotationState.lastY = event.clientY;
        return;
    }
    sendRotationDelta(deltaX * ROTATION_SENSITIVITY, -deltaY * ROTATION_SENSITIVITY);
    rotationState.lastX = event.clientX;
    rotationState.lastY = event.clientY;
}

function handleMouseUp() {
    rotationState.isRotating = false;
}

function sendRotationDelta(deltaAzimuth, deltaElevation) {
    if (ViewerState.socket && ViewerState.connected) {
        ViewerState.socket.emit('control_command', {
            command: 'rotate_delta',
            params: { azimuth: deltaAzimuth, elevation: deltaElevation },
        });
    }
}

function sendResetView() {
    if (ViewerState.socket && ViewerState.connected) {
        ViewerState.socket.emit('control_command', { command: 'reset_view', params: {} });
    }
}

function handleDoubleClick() {
    ImageTransform.scale = 1;
    applyImageTransform();
    sendResetView();
}

function handleContextMenu(event) {
    event.preventDefault();
}

function getTouchDistance(touches) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
}

function handleTouchStart(event) {
    event.preventDefault();
    const touches = event.touches;
    if (touches.length === 2) {
        ImageTransform.touchStartDistance = getTouchDistance(touches);
        ImageTransform.initialScale = ImageTransform.scale;
        touchRotationState.isRotating = false;
        touchRotationState.velocityX = 0;
        touchRotationState.velocityY = 0;
        return;
    }
    if (touches.length === 1) {
        touchRotationState.isRotating = true;
        touchRotationState.lastX = touches[0].clientX;
        touchRotationState.lastY = touches[0].clientY;
        touchRotationState.lastTime = Date.now();
        touchRotationState.velocityX = 0;
        touchRotationState.velocityY = 0;
    }
}

function handleTouchMove(event) {
    event.preventDefault();
    const touches = event.touches;
    if (touches.length === 2) {
        const distance = getTouchDistance(touches);
        if (ImageTransform.touchStartDistance > 0) {
            ImageTransform.scale = Math.max(0.1, Math.min(5,
                ImageTransform.initialScale * (distance / ImageTransform.touchStartDistance)));
            applyImageTransform();
        }
        return;
    }
    if (touches.length === 1 && touchRotationState.isRotating) {
        const touch = touches[0];
        const now = Date.now();
        const deltaX = touch.clientX - touchRotationState.lastX;
        const deltaY = touch.clientY - touchRotationState.lastY;
        if (Math.abs(deltaX) < TOUCH_CONFIG.minDelta && Math.abs(deltaY) < TOUCH_CONFIG.minDelta) return;
        const dt = now - touchRotationState.lastTime;
        if (dt > 0) {
            touchRotationState.velocityX = deltaX / dt * 16;
            touchRotationState.velocityY = deltaY / dt * 16;
        }
        touchRotationState.velocityX = Math.max(-TOUCH_CONFIG.maxVelocity,
            Math.min(TOUCH_CONFIG.maxVelocity, touchRotationState.velocityX));
        touchRotationState.velocityY = Math.max(-TOUCH_CONFIG.maxVelocity,
            Math.min(TOUCH_CONFIG.maxVelocity, touchRotationState.velocityY));
        sendRotationDelta(deltaX * TOUCH_CONFIG.sensitivity, -deltaY * TOUCH_CONFIG.sensitivity);
        touchRotationState.lastX = touch.clientX;
        touchRotationState.lastY = touch.clientY;
        touchRotationState.lastTime = now;
    }
}

function handleTouchEnd(event) {
    if (event.touches.length === 1) {
        const touch = event.touches[0];
        touchRotationState.lastX = touch.clientX;
        touchRotationState.lastY = touch.clientY;
        touchRotationState.lastTime = Date.now();
        if (Math.abs(touchRotationState.velocityX) > 0.1 || Math.abs(touchRotationState.velocityY) > 0.1) {
            applyInertia();
        }
        return;
    }
    ImageTransform.touchStartDistance = 0;
    touchRotationState.isRotating = false;
    if (Math.abs(touchRotationState.velocityX) > 0.5 || Math.abs(touchRotationState.velocityY) > 0.5) {
        applyInertia();
    } else {
        touchRotationState.velocityX = 0;
        touchRotationState.velocityY = 0;
    }
}

function applyInertia() {
    if (Math.abs(touchRotationState.velocityX) > 0.5 || Math.abs(touchRotationState.velocityY) > 0.5) {
        touchRotationState.velocityX *= TOUCH_CONFIG.inertiaDecay;
        touchRotationState.velocityY *= TOUCH_CONFIG.inertiaDecay;
        sendRotationDelta(touchRotationState.velocityX * TOUCH_CONFIG.sensitivity,
            -touchRotationState.velocityY * TOUCH_CONFIG.sensitivity);
        requestAnimationFrame(applyInertia);
    } else {
        touchRotationState.velocityX = 0;
        touchRotationState.velocityY = 0;
    }
}

/* ======================================================================
 * 器官控制面板
 * ====================================================================== */
const OPACITY_BG_COLORS = { 0: '#ffffff', 1: '#b8d4e8', 2: '#5dade2' };
const DROPDOWN_CONTAINER_IDS = [
    'liver-dropdown', 'liver-organ-dropdown', 'liver-pipe-dropdown', 'liver-other-dropdown',
    'kidney-dropdown', 'kidney-organ-dropdown', 'kidney-pipe-dropdown', 'kidney-other-dropdown',
    'lung-dropdown', 'lung-organ-dropdown', 'lung-pipe-dropdown', 'lung-other-dropdown',
    'brain-dropdown', 'brain-organ-dropdown', 'brain-pipe-dropdown', 'brain-other-dropdown',
];

function initOrganControls(labels) {
    if (!Array.isArray(labels)) return;
    clearAllDropdowns();
    labels.forEach((label, index) => {
        if (!label) return;
        const organName = label.name || `器官${index}`;
        const organId = label.organ_id || index;
        addOrganToDropdown(organName, organId, index);
    });

    ViewerState.labelOpacityStates = {};
    labels.forEach((label, index) => {
        if (!label) return;
        const organId = label.organ_id || index;
        ViewerState.labelOpacityStates[organId] = { state: 2, opacity: 1.0, isLesion: label.is_lesion || label.name === '病灶' };
    });
    updateAllLabelsDisplay();
}

function clearAllDropdowns() {
    DROPDOWN_CONTAINER_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
}

function addOrganToDropdown(organName, organId, index) {
    if (typeof organName !== 'string' || !organName.trim()) organName = `器官${index}`;

    let containerId;
    if (organName.includes('段') || organName.includes('叶') || organName.includes('脑')) containerId = `${ViewerState.currentTask}-dropdown`;
    else if (organName.includes('血管') || organName.includes('动脉') || organName.includes('静脉') ||
             organName.includes('气管') || organName.includes('输尿管')) containerId = `${ViewerState.currentTask}-pipe-dropdown`;
    else if (organName === '病灶') containerId = `${ViewerState.currentTask}-other-dropdown`;
    else containerId = `${ViewerState.currentTask}-organ-dropdown`;

    const container = document.getElementById(containerId);
    if (!container) return;

    const item = document.createElement('div');
    item.className = 'dropdown-item';
    item.setAttribute('data-organ-id', organId);
    item.setAttribute('data-organ-name', organName);
    item.innerHTML = `<span>${organName}</span>`;

    item.addEventListener('click', (event) => {
        event.stopPropagation();
        ViewerState.socket.emit('toggle_label_opacity_by_id', {
            organ_id: organId,
            organ_name: organName,
        });
        hideAllDropdowns();
    });

    container.appendChild(item);
}

function updateOrganOpacityDisplay(organId, state, opacity) {
    const item = document.querySelector(`[data-organ-id="${String(organId)}"]`);
    if (item) item.style.backgroundColor = OPACITY_BG_COLORS[state] || OPACITY_BG_COLORS[0];
}

function updateAllLabelsDisplay() {
    Object.entries(ViewerState.labelOpacityStates).forEach(([organId, stateInfo]) => {
        if (stateInfo) updateOrganOpacityDisplay(organId, stateInfo.state, stateInfo.opacity);
    });
}

function hideAllDropdowns() {
    document.querySelectorAll('.dropdown-container, .organ-dropdown-container, .pipe-dropdown-container, .other-dropdown-container')
        .forEach((d) => d.classList.remove('dropdown-show'));
}

function toggleDropdown(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const isShown = container.classList.contains('dropdown-show');
    hideAllDropdowns();
    if (!isShown) container.classList.add('dropdown-show');
}

/* ======================================================================
 * CT 视图
 * ====================================================================== */
const CTViewMode = { active: false, currentSlice: 0, maxSlices: 0, viewType: 'coronal' };
const CTScrollbar = { isDragging: false, startY: 0, startValue: 0 };
const CT_VIEW_ORDER = ['coronal', 'axial', 'sagittal'];
const CT_VIEW_NAMES = { coronal: '冠状面', axial: '轴状面', sagittal: '矢状面' };

function toggleCTView(event) {
    event.stopPropagation();
    const modelContainer = document.getElementById('modelContainer');
    const ctContainer = document.getElementById('ctContainer');
    const ctBtn = document.getElementById('ct-btn');
    if (!modelContainer || !ctContainer || !ctBtn) return;

    if (CTViewMode.active) {
        const idx = CT_VIEW_ORDER.indexOf(CTViewMode.viewType);
        if (idx === CT_VIEW_ORDER.length - 1) closeCTView();
        else switchToViewType(CT_VIEW_ORDER[idx + 1]);
    } else {
        openCTView();
    }
}

function openCTView() {
    const modelContainer = document.getElementById('modelContainer');
    const ctContainer = document.getElementById('ctContainer');
    const ctBtn = document.getElementById('ct-btn');

    CTViewMode.active = true;
    CTViewMode.viewType = 'coronal';
    CTViewMode.currentSlice = 0;

    ctContainer.classList.remove('ct-hidden');
    ctContainer.classList.add('ct-visible');
    modelContainer.style.height = '50%';
    ctContainer.style.height = '50%';
    ctBtn.style.backgroundColor = '#28a745';
    ctBtn.textContent = '冠状面';

    bindCTContainerEvents();
    loadCTSlice();
    updateRenderSize();
}

function switchToViewType(viewType) {
    const ctBtn = document.getElementById('ct-btn');
    CTViewMode.viewType = viewType;
    CTViewMode.currentSlice = 0;
    ctBtn.textContent = CT_VIEW_NAMES[viewType] || 'CT';
    loadCTSlice();
}

function closeCTView() {
    const modelContainer = document.getElementById('modelContainer');
    const ctContainer = document.getElementById('ctContainer');
    const ctBtn = document.getElementById('ct-btn');

    CTViewMode.active = false;
    ctContainer.classList.remove('ct-visible');
    ctContainer.classList.add('ct-hidden');
    modelContainer.style.height = '100%';
    ctBtn.style.backgroundColor = '';
    ctBtn.textContent = 'CT';

    unbindCTContainerEvents();
    updateRenderSize();
}

function loadCTSlice() {
    if (!ViewerState.socket || !ViewerState.connected) return;
    const wrapper = document.getElementById('ctSliceWrapper');
    const targetSize = wrapper && wrapper.clientWidth > 0 && wrapper.clientHeight > 0
        ? Math.max(256, Math.min(1024, Math.min(wrapper.clientWidth, wrapper.clientHeight)))
        : 512;

    ViewerState.socket.emit('request_ct_slice', {
        view_type: CTViewMode.viewType,
        slice_index: CTViewMode.currentSlice,
        target_size: targetSize,
    });
}

function displayCTSlice(data) {
    const ctSlice = document.getElementById('ctSlice');
    if (!ctSlice) return;
    ctSlice.src = 'data:image/png;base64,' + data.slice;
    ctSlice.style.display = 'block';
    if (data.slice_index !== undefined) CTViewMode.currentSlice = data.slice_index;
    if (data.max_slices !== undefined) CTViewMode.maxSlices = data.max_slices;
    updateScrollbarThumb();
}

let ctContainerEventsBound = false;

function bindCTContainerEvents() {
    const ctContainer = document.getElementById('ctContainer');
    const thumb = document.getElementById('ctScrollbarThumb');
    if (!ctContainer || ctContainerEventsBound) return;

    ctContainer.addEventListener('wheel', handleCTWheel, { passive: false });
    ctContainer.addEventListener('click', handleCTClick);
    if (thumb) {
        thumb.addEventListener('mousedown', handleScrollbarMouseDown, { passive: false });
        thumb.addEventListener('touchstart', handleScrollbarTouchStart, { passive: false });
    }
    const track = ctContainer.querySelector('.scrollbar-track');
    if (track) track.addEventListener('click', handleScrollbarTrackClick);
    ctContainerEventsBound = true;
}

function unbindCTContainerEvents() {
    const ctContainer = document.getElementById('ctContainer');
    const thumb = document.getElementById('ctScrollbarThumb');
    if (!ctContainer || !ctContainerEventsBound) return;

    ctContainer.removeEventListener('wheel', handleCTWheel);
    ctContainer.removeEventListener('click', handleCTClick);
    if (thumb) {
        thumb.removeEventListener('mousedown', handleScrollbarMouseDown);
        thumb.removeEventListener('touchstart', handleScrollbarTouchStart);
    }
    const track = ctContainer.querySelector('.scrollbar-track');
    if (track) track.removeEventListener('click', handleScrollbarTrackClick);
    ctContainerEventsBound = false;
}

function handleCTWheel(event) {
    event.preventDefault();
    const delta = event.deltaY > 0 ? 1 : -1;
    const next = CTViewMode.currentSlice + delta;
    if (next >= 0 && next < CTViewMode.maxSlices) {
        CTViewMode.currentSlice = next;
        loadCTSlice();
    }
}

function handleCTClick(event) {
    toggleCTView({ stopPropagation: () => {} });
}

function setCTSlice(newSlice) {
    newSlice = Math.max(0, Math.min(CTViewMode.maxSlices - 1, newSlice));
    if (newSlice !== CTViewMode.currentSlice) {
        CTViewMode.currentSlice = newSlice;
        updateScrollbarThumb();
        loadCTSlice();
    }
}

function updateScrollbarThumb() {
    const thumb = document.getElementById('ctScrollbarThumb');
    const track = document.querySelector('.scrollbar-track');
    if (!thumb || !track || CTViewMode.maxSlices <= 0) return;
    const trackHeight = track.getBoundingClientRect().height;
    const percentage = CTViewMode.currentSlice / (CTViewMode.maxSlices - 1 || 1);
    thumb.style.top = `${percentage * (trackHeight - 30)}px`;
    const number = document.getElementById('ctSliceNumber');
    if (number) number.textContent = `${CTViewMode.currentSlice + 1} / ${CTViewMode.maxSlices}`;
}

function handleScrollbarMouseDown(event) {
    event.preventDefault();
    event.stopPropagation();
    CTScrollbar.isDragging = true;
    CTScrollbar.startY = event.clientY;
    CTScrollbar.startValue = CTViewMode.currentSlice;
    document.addEventListener('mousemove', handleScrollbarMouseMove, { passive: false });
    document.addEventListener('mouseup', handleScrollbarMouseUp, { passive: false });
}

function handleScrollbarMouseMove(event) {
    if (!CTScrollbar.isDragging) return;
    event.preventDefault();
    const track = document.querySelector('.scrollbar-track');
    if (!track) return;
    const trackHeight = track.getBoundingClientRect().height;
    const deltaValue = ((event.clientY - CTScrollbar.startY) / (trackHeight - 30)) * (CTViewMode.maxSlices - 1 || 1);
    setCTSlice(Math.round(CTScrollbar.startValue + deltaValue));
}

function handleScrollbarMouseUp() {
    CTScrollbar.isDragging = false;
    document.removeEventListener('mousemove', handleScrollbarMouseMove);
    document.removeEventListener('mouseup', handleScrollbarMouseUp);
}

function handleScrollbarTouchStart(event) {
    event.preventDefault();
    event.stopPropagation();
    const touch = event.touches[0];
    CTScrollbar.isDragging = true;
    CTScrollbar.startY = touch.clientY;
    CTScrollbar.startValue = CTViewMode.currentSlice;
    document.addEventListener('touchmove', handleScrollbarTouchMove, { passive: false });
    document.addEventListener('touchend', handleScrollbarTouchEnd, { passive: false });
}

function handleScrollbarTouchMove(event) {
    if (!CTScrollbar.isDragging) return;
    event.preventDefault();
    const track = document.querySelector('.scrollbar-track');
    if (!track) return;
    const trackHeight = track.getBoundingClientRect().height;
    const deltaValue = ((event.touches[0].clientY - CTScrollbar.startY) / (trackHeight - 30)) * (CTViewMode.maxSlices - 1 || 1);
    setCTSlice(Math.round(CTScrollbar.startValue + deltaValue));
}

function handleScrollbarTouchEnd() {
    CTScrollbar.isDragging = false;
    document.removeEventListener('touchmove', handleScrollbarTouchMove);
    document.removeEventListener('touchend', handleScrollbarTouchEnd);
}

function handleScrollbarTrackClick(event) {
    event.stopPropagation();
    const track = event.currentTarget;
    const rect = track.getBoundingClientRect();
    const percentage = (event.clientY - rect.top) / rect.height;
    setCTSlice(Math.round(percentage * (CTViewMode.maxSlices - 1 || 1)));
}

/* ======================================================================
 * 任务切换与事件绑定
 * ====================================================================== */
function setActiveTask(task) {
    document.querySelectorAll('.org-switch button').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-target') === task);
    });
    document.querySelectorAll('.top-buttons').forEach((group) => group.classList.add('hidden'));
    const group = document.querySelector(`.${task}-group`);
    if (group) group.classList.remove('hidden');
}

function switchTask(task) {
    ViewerState.currentTask = task;
    setActiveTask(task);
    if (ViewerState.socket && ViewerState.connected) {
        if (['liver', 'kidney', 'lung', 'brain'].includes(task)) {
            ViewerState.socket.emit('show_organ_labels', { organ_type: task });
        }
    }
}

function bindEvents() {
    document.querySelectorAll('.org-switch button').forEach((btn) => {
        btn.addEventListener('click', () => switchTask(btn.getAttribute('data-target')));
    });

    document.querySelectorAll('.category-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown(btn.getAttribute('data-category') + '-dropdown'); });
    });
    document.querySelectorAll('.organ-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown(btn.getAttribute('data-organ') + '-organ-dropdown'); });
    });
    document.querySelectorAll('.pipe-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown(btn.getAttribute('data-pipe') + '-pipe-dropdown'); });
    });
    document.querySelectorAll('.other-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown(btn.getAttribute('data-other') + '-other-dropdown'); });
    });

    const ctBtn = document.getElementById('ct-btn');
    if (ctBtn) ctBtn.addEventListener('click', toggleCTView);

    document.addEventListener('click', () => hideAllDropdowns());
    window.addEventListener('resize', debounce(() => updateRenderSize(), 250));

    const container = document.getElementById('modelContainer');
    if (container) {
        container.addEventListener('wheel', handleWheel, { passive: false });
        container.addEventListener('mousedown', handleMouseDown);
        container.addEventListener('mousemove', handleMouseMove);
        container.addEventListener('mouseup', handleMouseUp);
        container.addEventListener('mouseleave', handleMouseUp);
        container.addEventListener('dblclick', handleDoubleClick);
        container.addEventListener('contextmenu', handleContextMenu);
        container.addEventListener('touchstart', handleTouchStart, { passive: false });
        container.addEventListener('touchmove', handleTouchMove, { passive: false });
        container.addEventListener('touchend', handleTouchEnd);
        container.addEventListener('touchcancel', handleTouchEnd);
    }
}

function updateRenderSize() {
    const container = document.getElementById('modelContainer');
    if (container && ViewerState.socket && ViewerState.connected) {
        ViewerState.socket.emit('set_render_size', {
            width: container.clientWidth,
            height: container.clientHeight,
        });
    }
}

/* ======================================================================
 * 患者信息显示
 * ====================================================================== */
function updatePatientInfo() {
    setText('patientName', ViewerState.patientName);
    setText('patientId', ViewerState.patientId.slice(-8));
    setText('createTime', formatDateTime(new Date()));
    setText('lastAccess', formatDateTime(new Date()));
}

function updatePatientInfoDisplay(data) {
    if (data.name) setText('patientName', data.name);
    if (data.id) setText('patientId', data.id);
    if (data.date) setText('createTime', data.date);
}

function showPatientNotFound() {
    const content = document.querySelector('.main-content');
    if (content) {
        content.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: center; height: 100vh; flex-direction: column;">
                <h1 style="font-size: 48px; margin-bottom: 16px;">😕</h1>
                <h2 style="margin-bottom: 8px;">患者信息未找到</h2>
                <p style="margin-bottom: 24px;">请返回主页面重新创建子页面</p>
                <button class="btn" onclick="window.location.href='index.html'">返回主页面</button>
            </div>`;
    }
}

/* ======================================================================
 * UI 工具函数
 * ====================================================================== */
function updateConnectionStatus(status, text) {
    const el = document.getElementById('statusText');
    if (el) el.textContent = text;
}

function showLoadingProgress() {
    const el = document.getElementById('loadingProgressContainer');
    if (el) el.style.display = 'flex';
}

function hideLoadingProgress() {
    const el = document.getElementById('loadingProgressContainer');
    if (el) el.style.display = 'none';
}

function updateLoadingProgress(data) {
    const container = document.getElementById('loadingProgressContainer');
    const bar = document.getElementById('loadingProgressBar');
    const percent = document.getElementById('loadingPercent');
    const message = document.getElementById('loadingMessage');
    if (!container) return;

    const stages = { starting: 10, loading: 30, processing: 60, rendering: 80, completed: 100, error: 100 };
    const progress = stages[data.status] || 0;
    const text = data.status === 'completed' ? '加载完成!' :
        data.status === 'error' ? '加载失败: ' + (data.message || '未知错误') : (data.message || '加载中...');

    container.style.display = 'flex';
    if (bar) bar.style.width = progress + '%';
    if (percent) percent.textContent = progress + '%';
    if (message) message.textContent = text;
}

function showToast(message, type = 'info') {
    const colors = { success: '#52c41a', error: '#ff4d4f', warning: '#faad14', info: '#1890ff' };
    const toast = document.createElement('div');
    toast.style.cssText = `position: fixed; top: 20px; right: 20px; padding: 12px 24px;
        background: ${colors[type] || colors.info}; color: white; border-radius: 4px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.15); z-index: 10000; font-size: 14px;`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func(...args), wait);
    };
}

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function formatDateTime(date) {
    return date.toLocaleString('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit',
    });
}

document.addEventListener('DOMContentLoaded', initViewer);
