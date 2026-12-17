FROM python:3.12-slim
WORKDIR /app
RUN groupadd -r turn && useradd -r -g turn turn && mkdir /data && chown turn:turn /data
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY app.py import_board.py ./
COPY static/ static/
COPY tests/ tests/
RUN python -m unittest discover -s tests -v
ENV PORT=8000 BOARD_DB=/data/board.sqlite3 PYTHONUNBUFFERED=1
USER turn
EXPOSE 8000
CMD ["python","app.py"]
