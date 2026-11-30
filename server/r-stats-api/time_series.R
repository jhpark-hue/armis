# Time Series Analysis Module for R Statistics API
# Supports: ARIMA, Decomposition, Forecasting, Seasonal Analysis

library(forecast)
library(tseries)
library(zoo)

# ARIMA Analysis
perform_arima_analysis <- function(data, date_column, value_column, 
                                   order = NULL, seasonal = FALSE, 
                                   forecast_periods = 12) {
  # Convert to data frame
  df <- json_to_dataframe(data)
  
  # Validate columns
  validate_columns(df, c(date_column, value_column))
  
  # Extract time series values
  values <- as.numeric(df[[value_column]])
  values <- values[!is.na(values)]
  
  if (length(values) < 10) {
    stop("Insufficient data points for ARIMA analysis (minimum 10 required)")
  }
  
  # Create time series object
  ts_data <- ts(values, frequency = if(seasonal) 12 else 1)
  
  # Fit ARIMA model
  if (is.null(order)) {
    # Auto ARIMA
    model <- auto.arima(ts_data, seasonal = seasonal, trace = FALSE)
  } else {
    # Manual order
    p <- order[1] %||% 1
    d <- order[2] %||% 1
    q <- order[3] %||% 1
    model <- arima(ts_data, order = c(p, d, q))
  }
  
  # Generate forecast
  fc <- forecast(model, h = forecast_periods)
  
  # Model diagnostics
  residuals_val <- residuals(model)
  
  # ADF test for stationarity
  adf_test <- tryCatch({
    adf.test(values, alternative = "stationary")
  }, error = function(e) NULL)
  
  # Box-Ljung test for residual autocorrelation
  box_test <- tryCatch({
    Box.test(residuals_val, lag = 10, type = "Ljung-Box")
  }, error = function(e) NULL)
  
  list(
    model_summary = list(
      order = as.list(arimaorder(model)),
      coefficients = as.list(coef(model)),
      aic = AIC(model),
      bic = BIC(model),
      log_likelihood = logLik(model)[[1]]
    ),
    forecast = list(
      point_forecast = as.list(fc$mean),
      lower_80 = as.list(fc$lower[,1]),
      upper_80 = as.list(fc$upper[,1]),
      lower_95 = as.list(fc$lower[,2]),
      upper_95 = as.list(fc$upper[,2])
    ),
    diagnostics = list(
      residual_mean = mean(residuals_val, na.rm = TRUE),
      residual_sd = sd(residuals_val, na.rm = TRUE),
      adf_statistic = if(!is.null(adf_test)) adf_test$statistic[[1]] else NA,
      adf_p_value = if(!is.null(adf_test)) adf_test$p.value else NA,
      is_stationary = if(!is.null(adf_test)) adf_test$p.value < 0.05 else NA,
      ljung_box_statistic = if(!is.null(box_test)) box_test$statistic[[1]] else NA,
      ljung_box_p_value = if(!is.null(box_test)) box_test$p.value else NA,
      residuals_uncorrelated = if(!is.null(box_test)) box_test$p.value > 0.05 else NA
    ),
    original_data = list(
      n_observations = length(values),
      mean = mean(values, na.rm = TRUE),
      sd = sd(values, na.rm = TRUE),
      min = min(values, na.rm = TRUE),
      max = max(values, na.rm = TRUE)
    )
  )
}

# Time Series Decomposition
perform_decomposition <- function(data, date_column, value_column, 
                                   frequency = 12, type = "additive") {
  df <- json_to_dataframe(data)
  validate_columns(df, c(date_column, value_column))
  
  values <- as.numeric(df[[value_column]])
  values <- values[!is.na(values)]
  
  if (length(values) < frequency * 2) {
    stop(paste("Insufficient data for decomposition. Need at least", 
               frequency * 2, "observations for frequency", frequency))
  }
  
  # Create time series with specified frequency
  ts_data <- ts(values, frequency = frequency)
  
  # Perform decomposition
  decomp <- decompose(ts_data, type = type)
  
  # STL decomposition for more robust results
  stl_decomp <- tryCatch({
    stl(ts_data, s.window = "periodic")
  }, error = function(e) NULL)
  
  # Calculate component strength
  trend <- decomp$trend[!is.na(decomp$trend)]
  seasonal <- decomp$seasonal[!is.na(decomp$seasonal)]
  random <- decomp$random[!is.na(decomp$random)]
  
  var_data <- var(values, na.rm = TRUE)
  trend_strength <- if(var_data > 0) 1 - var(random, na.rm = TRUE) / var_data else 0
  seasonal_strength <- if(var_data > 0) max(0, 1 - var(random, na.rm = TRUE) / var(seasonal + random, na.rm = TRUE)) else 0
  
  list(
    type = type,
    frequency = frequency,
    components = list(
      trend = as.list(decomp$trend),
      seasonal = as.list(decomp$seasonal),
      random = as.list(decomp$random)
    ),
    component_strength = list(
      trend_strength = trend_strength,
      seasonal_strength = seasonal_strength,
      has_strong_trend = trend_strength > 0.6,
      has_strong_seasonality = seasonal_strength > 0.6
    ),
    seasonal_pattern = list(
      seasonal_indices = as.list(unique(decomp$seasonal)[1:frequency]),
      peak_period = which.max(unique(decomp$seasonal)[1:frequency]),
      trough_period = which.min(unique(decomp$seasonal)[1:frequency])
    ),
    stl_available = !is.null(stl_decomp)
  )
}

# Time Series Forecasting with Multiple Methods
perform_forecast <- function(data, date_column, value_column, 
                             method = "arima", periods = 12, 
                             confidence = 0.95) {
  df <- json_to_dataframe(data)
  validate_columns(df, c(date_column, value_column))
  
  values <- as.numeric(df[[value_column]])
  values <- values[!is.na(values)]
  
  ts_data <- ts(values, frequency = 12)
  
  fc <- switch(method,
    "arima" = {
      model <- auto.arima(ts_data)
      forecast(model, h = periods, level = confidence * 100)
    },
    "ets" = {
      model <- ets(ts_data)
      forecast(model, h = periods, level = confidence * 100)
    },
    "holt-winters" = {
      if (length(values) < 24) {
        # Not enough data for Holt-Winters, fallback to ETS
        model <- ets(ts_data, model = "AAN")
        forecast(model, h = periods, level = confidence * 100)
      } else {
        model <- HoltWinters(ts_data)
        forecast(model, h = periods, level = confidence * 100)
      }
    },
    "theta" = {
      forecast(thetaf(ts_data, h = periods), level = confidence * 100)
    },
    "naive" = {
      forecast(naive(ts_data, h = periods), level = confidence * 100)
    },
    "snaive" = {
      forecast(snaive(ts_data, h = periods), level = confidence * 100)
    },
    {
      # Default to auto.arima
      model <- auto.arima(ts_data)
      forecast(model, h = periods, level = confidence * 100)
    }
  )
  
  # Calculate accuracy metrics (in-sample)
  accuracy_metrics <- tryCatch({
    acc <- accuracy(fc)
    list(
      me = acc[1, "ME"],
      rmse = acc[1, "RMSE"],
      mae = acc[1, "MAE"],
      mpe = acc[1, "MPE"],
      mape = acc[1, "MAPE"]
    )
  }, error = function(e) NULL)
  
  list(
    method = method,
    periods = periods,
    confidence_level = confidence,
    forecast = list(
      point = as.list(fc$mean),
      lower = as.list(fc$lower[,1]),
      upper = as.list(fc$upper[,1])
    ),
    model_info = list(
      method_full = fc$method
    ),
    accuracy = accuracy_metrics,
    historical = list(
      n_observations = length(values),
      last_value = tail(values, 1),
      mean = mean(values, na.rm = TRUE)
    )
  )
}

# Seasonal Pattern Analysis
analyze_seasonality <- function(data, date_column, value_column, frequency = 12) {
  df <- json_to_dataframe(data)
  validate_columns(df, c(date_column, value_column))
  
  values <- as.numeric(df[[value_column]])
  values <- values[!is.na(values)]
  
  if (length(values) < frequency * 2) {
    stop(paste("Need at least", frequency * 2, "observations for seasonal analysis"))
  }
  
  ts_data <- ts(values, frequency = frequency)
  
  # Decompose to extract seasonal component
  decomp <- decompose(ts_data, type = "additive")
  
  # Calculate seasonal indices
  seasonal_component <- decomp$seasonal[!is.na(decomp$seasonal)]
  seasonal_indices <- tapply(seasonal_component, 
                             cycle(ts(seasonal_component, frequency = frequency)), 
                             mean)
  
  # Seasonal strength test (using nsdiffs)
  n_seasonal_diffs <- nsdiffs(ts_data)
  
  # Kruskal-Wallis test for seasonal differences
  season_groups <- cycle(ts_data)
  kw_test <- tryCatch({
    kruskal.test(as.numeric(ts_data) ~ as.factor(season_groups))
  }, error = function(e) NULL)
  
  # Friedman test if applicable
  friedman_test <- tryCatch({
    if (length(values) >= frequency * 3) {
      matrix_data <- matrix(values[1:(frequency * (length(values) %/% frequency))], 
                           ncol = frequency, byrow = TRUE)
      friedman.test(matrix_data)
    } else {
      NULL
    }
  }, error = function(e) NULL)
  
  list(
    frequency = frequency,
    seasonal_indices = as.list(seasonal_indices),
    peak_period = which.max(seasonal_indices),
    trough_period = which.min(seasonal_indices),
    seasonal_amplitude = max(seasonal_indices) - min(seasonal_indices),
    tests = list(
      recommended_seasonal_diffs = n_seasonal_diffs,
      has_seasonality = n_seasonal_diffs > 0,
      kruskal_wallis = if(!is.null(kw_test)) list(
        statistic = kw_test$statistic[[1]],
        p_value = kw_test$p.value,
        significant = kw_test$p.value < 0.05
      ) else NULL,
      friedman = if(!is.null(friedman_test)) list(
        statistic = friedman_test$statistic[[1]],
        p_value = friedman_test$p.value,
        significant = friedman_test$p.value < 0.05
      ) else NULL
    ),
    interpretation = list(
      seasonality_detected = n_seasonal_diffs > 0 || 
                            (!is.null(kw_test) && kw_test$p.value < 0.05),
      strongest_period = which.max(abs(seasonal_indices)),
      weakest_period = which.min(abs(seasonal_indices))
    )
  )
}
