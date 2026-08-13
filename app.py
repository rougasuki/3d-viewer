"""
应用入口。

单进程服务：Flask 托管静态页面，Socket.IO 处理实时渲染事件。
"""

import atexit

from flask import Flask, send_from_directory
from flask_socketio import SocketIO

import config
from routes import api_bp
from events import register_events
from session_manager import SessionManager


def create_app():
    app = Flask(__name__, static_folder=None)
    app.config["SECRET_KEY"] = "3d-medical-viewer"

    # 会话管理器（供路由与事件共享）
    socketio = SocketIO(
        app,
        cors_allowed_origins="*",
        async_mode="threading",
        ping_timeout=60,
        ping_interval=25,
    )
    manager = SessionManager(socketio)
    app.extensions["session_manager"] = manager

    # REST API
    app.register_blueprint(api_bp, url_prefix="/api")

    # Socket.IO 事件
    register_events(socketio, manager)

    # 静态页面
    @app.route("/")
    def index():
        return send_from_directory(config.PROJECT_ROOT, "index.html")

    @app.route("/patient.html")
    def patient():
        return send_from_directory(config.PROJECT_ROOT, "patient.html")

    @app.route("/<path:filename>")
    def static_files(filename):
        return send_from_directory(config.PROJECT_ROOT, filename)

    app._socketio = socketio
    app._session_manager = manager
    atexit.register(manager.cleanup_all)
    return app, socketio, manager


def main():
    app, socketio, _ = create_app()
    print(f"服务已启动: http://localhost:{config.PORT}")
    # threading 模式下使用 Werkzeug 开发服务器（仅供学习/研究，生产请用 gunicorn 等）
    socketio.run(app, host=config.HOST, port=config.PORT,
                 debug=False, use_reloader=False, allow_unsafe_werkzeug=True)


if __name__ == "__main__":
    main()
