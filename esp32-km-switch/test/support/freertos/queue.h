#pragma once
#include <cstddef>
struct QueueMock;
using QueueHandle_t = QueueMock*;
QueueHandle_t xQueueCreate(size_t capacity, size_t width);
int xQueueSend(QueueHandle_t, const void*, int);
int xQueueReceive(QueueHandle_t, void*, int);
void xQueueReset(QueueHandle_t);
size_t uxQueueSpacesAvailable(QueueHandle_t);
